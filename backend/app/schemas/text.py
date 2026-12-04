"""用户输入文本的 UTF-8 可编码性校验。

背景：Python 的 json 解析器接受 U+D800 这类孤立 surrogate，Pydantic 也原样
放行；直到 SQLite 绑定或 `str.encode("utf-8")` 时才抛 UnicodeEncodeError，被兜底
成 500。这里在 schema 边界先拒绝，让调用方拿到 400。

只拒绝"无法编码成 UTF-8"的字符串（孤立 surrogate），不额外限制字符集——
用户名白名单、长度等仍由各 schema 自己的规则负责。
"""
from __future__ import annotations

from typing import Annotated, Any

from pydantic import AfterValidator


def reject_unpaired_surrogates(value: str) -> str:
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValueError("包含无法编码的 Unicode 字符") from exc
    return value


# 需要接收用户原文、又可能写进数据库的字符串字段用它。
Utf8Text = Annotated[str, AfterValidator(reject_unpaired_surrogates)]


def ensure_utf8_tree(value: Any) -> None:
    """递归检查 JSON 树里的字符串（含对象 key）；用显式栈避免深嵌套爆栈。"""
    stack = [value]
    while stack:
        node = stack.pop()
        if isinstance(node, str):
            reject_unpaired_surrogates(node)
        elif isinstance(node, dict):
            for key, item in node.items():
                if isinstance(key, str):
                    reject_unpaired_surrogates(key)
                stack.append(item)
        elif isinstance(node, list):
            stack.extend(node)
