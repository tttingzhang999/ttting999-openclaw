# tle-review

在 Discord 用 `/tle-review` 回答 [tw-live-events](https://github.com/tttingzhang999/tw-live-events) 的待審項目。

這是 OpenClaw plugin，不是 skill。OpenClaw 直接執行指令，LLM 不會讀到要求，也不會讀到網頁來的標題，所以標題裡的文字不能觸發核准。plugin 沒有提供任何 tool 給 agent。

## 用法

```text
/tle-review list                      待審項目
/tle-review list names                只列不認得的名稱
/tle-review show 12                   一個項目的內容和可用的回答
/tle-review approve 12 city=臺北市     核准
/tle-review reject 12                 拒絕
```

欄位和規則由 tw-live-events 的 `review` 指令決定，見該 repo 的 README「審核」。`show` 會列出可以直接複製的指令。

## 安全

- 只接受 Discord 訊息，而且 OpenClaw 提供的 sender id 必須在 `ownerIds` 裡。其他人只會看到拒絕訊息，plugin 不會啟動任何程式。
- 訊息的每個字都是獨立參數，不經過 shell。
- 子程式只拿到 `PATH` 和 `HOME`。資料庫網址放在 `command` 指定的 env 檔，不放在 OpenClaw 設定裡。
- 指令失敗或超過 30 秒時，回覆只說失敗，原因寫在 Gateway 的 log。

## 設定

| 欄位       | 內容                                                                          |
| ---------- | ----------------------------------------------------------------------------- |
| `ownerIds` | 可以審核的 Discord user id，至少一個。只填真人使用的帳號，不要填 bot 的帳號   |
| `command`  | 啟動 tw-live-events pipeline 的程式和參數。plugin 會在後面加上 `review` 和其他參數 |

```json5
{
  plugins: {
    entries: {
      'tle-review': {
        config: {
          ownerIds: ['<DISCORD_USER_ID>'],
          command: [
            'node',
            '--env-file=<REVIEW_ENV_FILE>',
            '<TW_LIVE_EVENTS_DIR>/apps/pipeline/src/main.ts',
          ],
        },
      },
    },
  },
}
```

env 檔只需要一行 `REVIEW_DATABASE_URL`，用只能審核的資料庫角色連線。真實的 id、路徑和密碼不要 commit。

## 安裝

```bash
openclaw plugins install ./plugins/tle-review   # 複製到 OpenClaw；需要設定的 plugin 先保持停用
# 在 openclaw.json 填好上面的設定
openclaw plugins enable tle-review
```

審核頻道最好綁定到沒有 tool 的 agent，因為回覆會留在該頻道的對話紀錄裡。

## 測試

```bash
cd plugins/tle-review && node --test
```
