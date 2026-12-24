---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-12-pinned-prompt-references

[English](2026-11-12-pinned-prompt-references.md) | 中文

## 概述

向持久化 Session 日志新增两种用户输入的内容变体：`file-reference`（工作区相对或绝对路径，可带 1-based 行范围）与 `terminal-selection`（终端选中原文及其捕获目录）。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-12-pinned-prompt-references
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-25-latest-reminder-source"
    after: "69866fc9bdf5b5c83caba56aa944dc7c54e14414d5773ff8f3c9e535a353eedd"
    decision: same-version
  - root: "event:assistant/attempt"
    previous: "2026-12-23-max-tokens-lowered-cap"
    after: "4fb813c641a031f57d71bcf11e604a20ddbb40c82721ac2b272264fbd37e5f2b"
    decision: same-version
  - root: "event:assistant/message"
    previous: "2026-12-23-max-tokens-lowered-cap"
    after: "656969509c68713a23a68ebaf40dc14dcb96fb5fdace1de4e52004762666f7b6"
    decision: same-version
  - root: "event:compaction/summary"
    previous: "2026-12-13-compaction-summary-request-omissions"
    after: "1ef7b2eb39571cc3af922c9d29cff743d6a03e56ce7a6c9c3f39532e527394fc"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "3f3e4c6636612256ae5ebffac5cc770d84d68caeb29079ec0df97a7665cd915d"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "f3ef0809cd49e90b68b9d445ed33ac3d7b0fdeb692e8d005c7443c48b8475e7b"
    decision: same-version
  - root: "event:system/message"
    previous: "2026-10-21-system-section-admissions"
    after: "bdc34652b39f638a9f7aeb0474d97b61af1bf99129aa005c9cad17bc922596fd"
    decision: same-version
  - root: "event:team/message/queued"
    previous: "2026-09-16-session-format-v4"
    after: "215c6add1259fac8ca3b09b5d55dffb69e6abb87b0fb7d26e51866a9862f24f8"
    decision: same-version
  - root: "event:tool/ptc-dispatch"
    previous: "2026-10-05-ptc-operation-metadata"
    after: "07a3438d00221a976353849d877e92754be7e1d944e14802bf8287742f981b09"
    decision: same-version
  - root: "event:tool/result"
    previous: "2026-09-16-session-format-v4"
    after: "db40c5cfde22d7e80f983129990bb97063ca6cb3db216564490fcee9fffb931b"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "82f56b1b5eca904d5cef2ff22d698748126d52276b961b25fe29a275821d329a"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有内容块不变：两种变体使用新的 `type` 判别值，旧记录保持原有结构与语义，当前读取方原样恢复。变体只出现在用户钉住引用或终端选中的新记录中。请求组装在发送时把路径／行范围投影为文本、把终端选中包装为 `<terminal_selection>` 元素，因此库里存的是引用而不是文件副本。头部版本保持不变，因为判别值不会与已有内容块混淆：改动前的写入方不会产生这些标签，缺少该变体的版本也无法把它们误读成已知变体。旧版本不支持读取更新版本的日志，未知内容标签会被跳过或拒绝，而不会映射到已有内容块。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/llm/llm/tests packages/attachment/attachment/tests packages/api/session-controller/tests packages/session/session-persistence/tests packages/session/session-persistence-jsonl/tests packages/session/session-projection-cache/tests packages/session-query/session-log-export/tests：101 个测试文件通过，2429 个用例通过，1 个跳过。该次运行中唯一的失败是 session-persistence-jsonl 的 zstd 生成冲突用例，在本改动的持久化编辑被还原后同样失败。pnpm exec vitest run packages/client/ui-chat/tests packages/client/ui-workspace/tests packages/client/ui-sidebar-right/tests packages/client/ui-sidebar-terminal/tests packages/client/ui-sidebar-documentpreview/tests：301 个测试文件、3936 个用例通过。

<a id="dev-note"></a>
## 开发备注

无。
