"""选择题标准答案的归一化解析。

模型和历史数据里常见 `（B）`、`D（$1$）`、`(A) $...$` 这类写法。先把 Markdown/
LaTeX 包裹符和括号剥掉，再只接受开头的 A–F；解析不出来时返回 None，由调用方
按 fail-closed 处理，不能退回客户端自评。
"""
from __future__ import annotations

import re

_FULLWIDTH = str.maketrans({"（": "(", "）": ")", "【": "[", "】": "]", "　": " "})
_PREFIX = re.compile(r"^(?:选|答案|故选|选项)\s*[:：]?\s*", re.I)
_LEADING = re.compile(r"^[\(\[（【]+")
_TRAILING = re.compile(r"[\)\]）】]+$")
_LETTER = re.compile(r"^([A-F])(?=$|[\(\[\)\]\s.。，,、:：])")
_SINGLE_LOWER = re.compile(r"^([a-f])$")


def parse_choice_answer(answer_md: str | None) -> str | None:
    text = (answer_md or "").translate(_FULLWIDTH)
    text = re.sub(r"[*_`$]", "", text).strip()
    text = _PREFIX.sub("", text)
    text = _LEADING.sub("", text)
    text = _TRAILING.sub("", text).strip()
    match = _LETTER.match(text)
    if match:
        return match.group(1)
    match = _SINGLE_LOWER.match(text)
    return match.group(1).upper() if match else None
