"""后台任务 worker（12号 §3.2/§3.3 + ADR-006 三段并发）：消费 generation_task，调 LLM，写回结果。

设计要点：
- 独立线程 + 每步独立短事务；调 LLM 时不持有事务（05 §9.3）
- 启动时把 running 重置为 queued（进程重启不留卡死的任务）
- analysis：写回 question.analysis + 按 knowledge_points 同步 tags
- quiz：一段一题，成功后只写自己那一格（target_index），不动其它两段
- 失败自动重试 1 次（requeue，且跑完不到 90s 才排），仍失败置 failed；任务中心可手动 retry
"""
from __future__ import annotations

import logging
import threading
import time
from datetime import timedelta
from functools import partial

from sqlalchemy import select, update
from sqlalchemy.orm import Session, sessionmaker

from app.ai import prompts, validator
from app.ai.client import OPERATION_ANALYSIS, OPERATION_QUIZ, build_llm_client
from app.ai.errors import AIError
from app.ai.llm_config import resolve_llm_config
from app.ai.pipeline import run as pipeline_run
from app.core.config import settings
from app.db.base import utcnow
from app.models import GeneratedQuestion, GenerationTask, Question, User
from app.services import ai_log, subject_service
from app.services.question_service import sync_tags, to_storage
from app.services.task_service import segment_difficulty
from app.utils.choice_answer import parse_choice_answer

logger = logging.getLogger(__name__)

# 用户可见的兜底文案：原始异常只进日志 / ai_call_logs（#156 / ARTEX L9）。
_PUBLIC_INTERNAL_ERROR = "任务执行失败，请稍后重试"
_STALE_TASK_ERROR_CODE = "TASK_TIMEOUT"
_STALE_TASK_MESSAGE = "任务执行超时，请重试"
_SWEEP_INTERVAL_S = 30.0


class TaskInputError(Exception):
    """任务依赖的数据已不可用（父题被物理删除或软删）。不重试，直接落 failed。"""

    code = "QUESTION_NOT_FOUND"
    public_message = "关联错题已删除或不存在，无法继续处理"


def _llm_client(session_factory=None, user_id=None):
    """worker 用的客户端；测试 monkeypatch 这个函数换替身。

    有用户上下文时解析 BYOK（用户 Key → 系统 Key），连接池按 Key 哈希在 client 里复用。
    mock 模式不需要 Key，直接短路。
    """
    if settings.llm_mock or session_factory is None or user_id is None:
        return build_llm_client()
    return build_llm_client(resolve_llm_config(session_factory, user_id))


def reset_stale_running(session_factory: sessionmaker) -> int:
    """启动时把上一进程留下的 running 任务放回队列。"""
    with session_factory() as session:
        stale = list(session.scalars(select(GenerationTask).where(GenerationTask.status == "running")))
        for task in stale:
            task.status = "queued"
        session.commit()
        return len(stale)


def _claim_next(session: Session) -> GenerationTask | None:
    """FIFO 领取一个任务。

    先查候选 id，再用条件 UPDATE（WHERE status='queued'）原子抢占：
    两个 worker 同时领到同一任务时，只有一个 rowcount=1，另一个下一圈再试。
    """
    candidate_id = session.scalar(
        select(GenerationTask.id)
        .where(GenerationTask.status == "queued")
        .order_by(GenerationTask.created_at.asc(), GenerationTask.id.asc())
        .limit(1)
    )
    if candidate_id is None:
        return None

    result = session.execute(
        update(GenerationTask)
        .where(GenerationTask.id == candidate_id, GenerationTask.status == "queued")
        .values(status="running", started_at=utcnow())
    )
    session.commit()
    if result.rowcount == 0:
        return None
    return session.get(GenerationTask, candidate_id)


def _active_question(session: Session, question_id: int) -> Question:
    """父题必须物理存在且未软删；软删后不能再写回结果或生成孤儿题。"""
    question = session.get(Question, question_id)
    if question is None or question.deleted_at is not None:
        raise TaskInputError(f"关联错题 {question_id} 已删除或不存在")
    return question


def _question_payload(session: Session, question_id: int) -> dict:
    question = _active_question(session, question_id)
    analysis = question.analysis or {}
    return {
        "subject": question.subject,
        "question_type": question.question_type,
        "content_md": question.content_md,
        "answer_md": question.answer_md,
        "explanation_md": question.explanation_md,
        "options": question.options,
        "blanks": question.blanks,
        # 生成段的提示词要"同知识点"（14 号 D2）：优先用分析结果，
        # 分析还没跑就用用户打的标签，两个都没有时提示词里会写"自己从题干判断"
        "knowledge_points": analysis.get("knowledge_points") or [],
        "tags": [tag.name for tag in question.tags],
    }


def _write_call_log(
    session_factory: sessionmaker,
    task: GenerationTask,
    operation: str,
    status: str,
    usage=None,
    error_code: str | None = None,
    raw_text: str | None = None,
    type_policy: str | None = None,
    key_source: str | None = None,
    model_override: str | None = None,
) -> None:
    """任务侧的薄封装：归属和排队时长从 task 上取，写库规则交给 ai_log（05 §9.3）。"""
    ai_log.write_call_log(
        session_factory,
        task.user_id,
        operation,
        status,
        question_id=task.question_id,
        usage=usage,
        error_code=error_code,
        raw_text=raw_text,
        queue_wait_ms=int((utcnow() - task.created_at).total_seconds() * 1000),
        type_policy=type_policy,
        key_source=key_source,
        model_override=model_override,
    )


def _safe_write_call_log(session_factory: sessionmaker, task: GenerationTask, *args, **kwargs) -> None:
    """调用日志失败不能改变任务终态，更不能把异常穿出 execute_task。"""
    try:
        _write_call_log(session_factory, task, *args, **kwargs)
    except Exception:  # noqa: BLE001
        logger.warning(
            "任务 %s 的 AI 调用日志写入失败（不改变任务终态）",
            getattr(task, "id", "?"),
            exc_info=True,
        )


def sweep_stale_running(session_factory: sessionmaker, *, now=None) -> int:
    """运行期看门狗：running 超过 TASK_STALE_RUNNING_S 仍无终态的一律置 failed。

    覆盖 worker 在异常路径上彻底退出（例如 payload 读取失败）而没有落终态的情况；
    启动时的 reset_stale_running 只处理进程重启，管不到活着的进程。
    """
    now = now or utcnow()
    cutoff = now - timedelta(seconds=settings.task_stale_running_s)
    with session_factory() as session:
        result = session.execute(
            update(GenerationTask)
            .where(
                GenerationTask.status == "running",
                GenerationTask.started_at.is_not(None),
                GenerationTask.started_at < cutoff,
            )
            .values(
                status="failed",
                finished_at=now,
                error_code=_STALE_TASK_ERROR_CODE,
                error_message=_STALE_TASK_MESSAGE,
            )
        )
        session.commit()
        return result.rowcount


def execute_task(session_factory: sessionmaker, task_id: int) -> None:
    """执行单个任务：调 pipeline，写结果。所有异常都转成任务失败，不往外抛。"""
    with session_factory() as session:
        task = session.get(GenerationTask, task_id)
        if task is None:
            return
        is_analysis = task.stage == "analysis"
        operation = OPERATION_ANALYSIS if is_analysis else OPERATION_QUIZ
        user_id = task.user_id
        question_id = task.question_id
        # 迁移前入队的 quiz 任务没有这两列，按默认递增档跑（slot 落 1），
        # 不然老库里一条 queued 的旧任务会在这里 KeyError 变 INTERNAL_ERROR
        slot = task.target_index or 1
        difficulty = task.difficulty or segment_difficulty(slot)
        # BE-026（issue #44）：题型一致性开关在**执行时**读，不在入队时快照。
        # 用户在任务排队期间改了设置，跑出来的就该按新设置——入队快照会出现
        # "我明明关了开关还是被拒"这种没法解释的状态差。
        # 读不到用户（理论上只剩历史脏数据）按默认开启处理，与列的 DEFAULT 一致。
        owner = session.get(User, user_id)
        enforce = bool(owner.enforce_same_question_type) if owner else True
        type_policy = None if is_analysis else ("strict" if enforce else "soft")

    # Key 和 payload 都在 try 内解析：父题被删除、密文解不开、两边都没 Key，
    # 都必须让任务落终态；放在 try 外会穿出 execute_task，任务永远停在 running
    # 且不能手动 retry（#156 / ARTEX L10）。
    client = None
    try:
        with session_factory() as payload_session:
            payload = _question_payload(payload_session, question_id)
            siblings: tuple[str, ...] = ()
            if is_analysis:
                messages = prompts.analysis_messages(payload)
            else:
                messages = prompts.quiz_messages(
                    payload, target_index=slot, difficulty=difficulty,
                    type_policy=type_policy or "soft",
                )
                siblings = tuple(
                    row.content_md
                    for row in payload_session.scalars(
                        select(GeneratedQuestion).where(
                            GeneratedQuestion.parent_question_id == question_id,
                            GeneratedQuestion.deleted_at.is_(None),
                        )
                    )
                    # 同组其它格：用 Python 比而不是 SQL 的 !=，因为 target_index
                    # 可能是 NULL（迁移前的老行），NULL != 1 在 SQL 里不成立，
                    # 那些老题就会既不被排除、也不参与查重
                    if row.target_index != slot
                )

        client = _llm_client(session_factory, user_id)
        # retry_limit=0：任务级重试由 _fail_or_requeue 统一做（12号 §3.2 只重试 1 次），
        # pipeline 内部不再叠加重试，否则一个坏输出任务最多打 4 次 LLM
        result = pipeline_run(
            client, operation, messages,
            parse=validator.AnalysisResult if is_analysis else None,
            # 原题题干与同组其它段都要传进校验：前者拦「把原题抄一遍」，
            # 后者拦「两段出了逐字相同的题」（05 §7.2 第 3 条）
            custom_validate=(
                None
                if is_analysis
                else partial(
                    validator.validate_segment,
                    difficulty=difficulty,
                    original_content_md=payload["content_md"],
                    sibling_content_mds=siblings,
                    original_question_type=payload["question_type"],
                    type_policy=type_policy or "soft",
                )
            ),
            retry_limit=0,
        )
        # 写回也在这一段里：落库异常一样得有终态，
        # 否则任务会永远停在 running，队列里白占一个并发位。
        # 看门狗可能已在 LLM 调用期间把任务置 failed；迟到结果不再写回。
        if is_analysis:
            applied = _apply_analysis(session_factory, task_id, result)
        else:
            applied = _apply_segment(session_factory, task_id, result, user_id, slot,
                                     difficulty, type_policy)
        # 无论是否写回，LLM 调用本身都发生了：成功日志照记，避免成本漏账。
        _safe_write_call_log(session_factory, task, operation, status="success",
                             usage=result.usage, raw_text=result.usage.text,
                             type_policy=type_policy,
                             key_source=getattr(client, "key_source", None))
        if not applied:
            logger.warning("任务 %s 已不在运行中，丢弃迟到的成功结果", task_id)
            return
    except TaskInputError as exc:
        logger.warning("任务 %s 输入不可用：%s", task_id, exc)
        _safe_write_call_log(session_factory, task, operation, status="error",
                             error_code=exc.code, raw_text=str(exc),
                             type_policy=type_policy,
                             key_source=getattr(client, "key_source", None),
                             model_override=getattr(client, "model", None))
        _fail_or_requeue(session_factory, task_id, exc.code, exc.public_message)
        return
    except AIError as exc:
        # 坏输出的原文（pipeline 挂在 exc.raw_text 上）一定要落库：
        # 只记「AI_INVALID_OUTPUT」的话，没法定位是 prompt 的问题还是模型的问题
        _safe_write_call_log(session_factory, task, operation, status="error",
                             error_code=exc.error_code, raw_text=exc.raw_text,
                             type_policy=type_policy,
                             key_source=getattr(client, "key_source", None),
                             model_override=getattr(client, "model", None))
        _fail_or_requeue(session_factory, task_id, exc.error_code, exc.message)
        return
    except Exception as exc:  # noqa: BLE001  # 未预期异常也要让任务有终态
        logger.exception("任务 %s 执行异常", task_id)
        _safe_write_call_log(session_factory, task, operation, status="error",
                             error_code="INTERNAL_ERROR", raw_text=str(exc),
                             type_policy=type_policy,
                             key_source=getattr(client, "key_source", None),
                             model_override=getattr(client, "model", None))
        # 原始异常只进日志/调用日志，用户可见文案不带 SQL/列名/参数。
        _fail_or_requeue(session_factory, task_id, "INTERNAL_ERROR", _PUBLIC_INTERNAL_ERROR)
        return

    with session_factory() as session:
        # 条件更新：只有仍是 running 才置 done，避免看门狗已置 failed 后被迟到结果
        # 反向覆盖成 done（failed→done 跳变会让任务中心状态与用户预期不一致）。
        result_update = session.execute(
            update(GenerationTask)
            .where(
                GenerationTask.id == task_id,
                GenerationTask.status.in_(("running", "queued")),
            )
            .values(status="done", finished_at=utcnow())
        )
        rowcount = result_update.rowcount
        session.commit()
    if rowcount != 1:
        logger.warning("任务 %s 在写回后被置为终态，保留原状态", task_id)


def _apply_analysis(session_factory: sessionmaker, task_id: int, result) -> bool:
    analysis = result.value
    with session_factory() as session:
        task = session.get(GenerationTask, task_id)
        if task is None or task.status not in ("running", "queued"):
            logger.warning(
                "任务 %s 当前状态为 %s，丢弃迟到的分析结果",
                task_id,
                getattr(task, "status", None),
            )
            return False
        question = _active_question(session, task.question_id)
        # answer_md/explanation_md 属于题目本体，不塞进 analysis JSON（确认单 14 号 §3）：
        # 两处都存就会各说各话，前端详情页读的是 question.answer_md。
        question.analysis = analysis.model_dump(exclude={"answer_md", "explanation_md"})
        ai_subject = (analysis.subject or "").strip()[:32]
        if (
            ai_subject
            and ai_subject not in subject_service.RESERVED_NAMES
            and question.subject in {subject_service.PENDING_SUBJECT, ""}
        ):
            question.subject = ai_subject
            subject_service.ensure(session, question.user_id, ai_subject)
        # 原题已经填过的不覆盖——学生手写的答案优先于 AI 猜的
        if not (question.answer_md or "").strip():
            question.answer_md = analysis.answer_md
        if not (question.explanation_md or "").strip():
            question.explanation_md = analysis.explanation_md
        # merge=True：AI 知识点是追加，冲掉用户手动标签是数据丢失
        sync_tags(session, question, analysis.knowledge_points, merge=True)
        session.commit()
        return True


def _apply_segment(
    session_factory: sessionmaker, task_id: int, result, user_id: int,
    slot: int, difficulty: str, type_policy: str | None = None,
) -> bool:
    """一段成功只写自己那一格（14 号 Q2-A 的按格替换）。

    软删范围限定在同一个 target_index：一段成功就删整组会把另外两段刚写好的题抹掉，
    那是并发 worker 之间最容易互相踩的地方，所以宁可留同一格的历史行也不跨格删。
    归属也带上：入口的软删已经加了 user_id，#114 之后"按格替换"是常态路径，
    两处口径要一致（脏数据/历史行不该被别人的任务抹掉）。
    """
    spec = result.value
    with session_factory() as session:
        task = session.get(GenerationTask, task_id)
        if task is None or task.status not in ("running", "queued"):
            logger.warning(
                "任务 %s 当前状态为 %s，丢弃迟到的生成结果",
                task_id,
                getattr(task, "status", None),
            )
            return False
        _active_question(session, task.question_id)
        answer_md = spec.answer_md
        if spec.question_type == "choice":
            label = parse_choice_answer(answer_md)
            if label is not None:
                answer_md = label
        session.execute(
            update(GeneratedQuestion)
            .where(
                GeneratedQuestion.parent_question_id == task.question_id,
                GeneratedQuestion.user_id == task.user_id,
                GeneratedQuestion.deleted_at.is_(None),
                GeneratedQuestion.target_index == slot,
            )
            .values(deleted_at=utcnow())
        )
        session.add(
            GeneratedQuestion(
                parent_question_id=task.question_id,
                user_id=user_id,
                target_index=slot,
                content_md=spec.content_md,
                answer_md=answer_md,
                explanation_md=spec.explanation_md,
                question_type=spec.question_type,
                options=to_storage(spec.options),
                blanks=to_storage(spec.blanks),
                difficulty=difficulty,
                model=result.usage.model,
                prompt_version=prompts.prompt_version(
                    OPERATION_QUIZ, type_policy=type_policy or "soft"
                ),
                validation_status="valid",
            )
        )
        session.commit()
        return True


# 重试无意义的错误：Key 不换 / 父题已删除，第二次仍是同样的结果，白等一轮还多打一次 LLM
NO_RETRY_ERROR_CODES = frozenset({"AI_INVALID_KEY", "QUESTION_NOT_FOUND"})


def _fail_or_requeue(session_factory: sessionmaker, task_id: int, code: str, message: str) -> None:
    with session_factory() as session:
        task = session.get(GenerationTask, task_id)
        if task is None:
            return
        if task.status not in ("running", "queued"):
            logger.warning("任务 %s 已是 %s，忽略迟到的失败回写", task_id, task.status)
            return
        # 14 号 D8：跑过 90s 的段不再自动重排。三段并发下一个坏输出如果排队重试，
        # 用户会在骨架卡上等到 4 分钟；直接 failed 让前端出"这一格可重试"的卡更快有终态。
        ran_s = (utcnow() - task.started_at).total_seconds() if task.started_at else 0.0
        retryable = code not in NO_RETRY_ERROR_CODES
        if (
            retryable
            and task.retry_index < settings.task_retry_limit
            and ran_s <= settings.task_requeue_deadline_s
        ):
            task.status = "queued"  # 自动重试：回队列排到队尾之后（按 created_at 排仍是老位置）
            task.retry_index += 1
        else:
            task.status = "failed"
            task.finished_at = utcnow()
        # 失败原因两种终态都记：requeue 时任务中心也要能看出「为什么又排了一次」
        task.error_code = code
        task.error_message = message
        session.commit()


def worker_loop(session_factory: sessionmaker, stop_event: threading.Event) -> None:
    """轮询队列直到 stop_event；空转间隔 1 秒。"""
    last_sweep = 0.0
    while not stop_event.is_set():
        try:
            now = time.monotonic()
            if now - last_sweep >= _SWEEP_INTERVAL_S:
                try:
                    sweep_stale_running(session_factory)
                except Exception:  # noqa: BLE001  # 看门狗失败不能杀死 worker
                    logger.exception("扫描卡在 running 的任务失败")
                last_sweep = now
            with session_factory() as session:
                task = _claim_next(session)
            if task is None:
                stop_event.wait(1.0)
                continue
            logger.info("worker 领取任务 %s（stage=%s）", task.id, task.stage)
            execute_task(session_factory, task.id)
        except Exception:  # noqa: BLE001  # worker 单圈异常不能杀死线程
            logger.exception("worker 循环异常")
            stop_event.wait(1.0)


def start_workers(session_factory: sessionmaker, count: int) -> tuple[threading.Event, list[threading.Thread]]:
    stop_event = threading.Event()
    threads = [
        threading.Thread(
            target=worker_loop, args=(session_factory, stop_event),
            name=f"task-worker-{i}", daemon=True,
        )
        for i in range(max(1, count))
    ]
    for thread in threads:
        thread.start()
    return stop_event, threads


def stop_workers(stop_event: threading.Event, threads: list[threading.Thread], timeout_s: float = 10.0) -> None:
    stop_event.set()
    deadline = time.monotonic() + timeout_s
    for thread in threads:
        thread.join(timeout=max(0.0, deadline - time.monotonic()))
