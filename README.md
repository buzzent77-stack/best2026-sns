# あなたが選ぶベスト2026位

「くだらない発想が、AIを育てる。」自由なお題にAIと人が一行ずつ答えるSNSです。左右どちらかにいいねを付け、同題投稿ではAI回答を引き継げます。

## 公開試遊版

[ベスト2026位](https://best2026.buzzent.net/) は一般公開中です。公開環境では Adaption Responses API の `glm-5.3-flash` を使用する設定で稼働しています。ローカル起動時の既定は模擬生成です。

AI育成機能では、承認した人間の発想を次回の生成指示へ反映する仕組みを実装しています。ローカルで参照動作を確認済みです。実モデルによる品質向上と自動再学習は未実証です。

## 提出候補をローカルで起動

Node.js 24以上。プロジェクト直下で以下を実行し、[ローカル画面](http://127.0.0.1:20487/)を開きます。

```powershell
npm ci
$env:BEST26_SUBMISSION='1'
npm run dev:next -- 20487
```

編集作例20件を同梱します。初回起動時に専用のPGlite DBへ登録します。通常は模擬生成を表示し、投稿といいねは `.work-tmp/submission-db` に保存します。作例は権利確認済みの承認台帳を使用します。ローカル運用台帳がある場合は次回起動時に取消を反映します。

| サーバーの環境変数 | 用途 |
|---|---|
| `BEST26_SUBMISSION` | `1` で提出用入口 |
| `BEST26_SUBMISSION_LIVE` | 任意。許可済みの実生成を有効にし、別DBに保存 |
| `ADAPTION_API_KEY` | 実生成時のみ必須。サーバープロセスで供給 |
| `BEST26_ADAPTION_MODEL_ID` | 任意。配布ソースの既定は `gemma-4-31b-it`（公開環境のモデル設定とは別） |

実生成は通常画面の生成ボタンから、サーバーがAdaption Responses APIへお題と生成指示を送ります。指示には同型の承認済み独自作例が最大1件入ります。ブラウザには鍵を渡しません。右欄の回答・表示名・投稿履歴は外部へ送信しません。同題継承は保存済みの左欄を使います。

投稿者名を開くと公開中の投稿を新着順に表示します。本人の変更はマイページから行え、既存投稿にも最新の表示名が反映されます。APIは公開投稿IDを入口に使い、匿名アカウントの内部IDは返しません。

表示名を設定すると、他ユーザーをフォローできます。プロフィールの人数からフォロー・フォロワー一覧を開けます。「フォロー中」には対象ユーザーの公開投稿が表示され、フォロー状態はローカルDBに保存されます。

正式認証のローカル統合には専用Supabaseプロジェクトを使用します。20493で動かす場合は、そのプロジェクトに `http://127.0.0.1:20493/auth?state=…` の戻り先設定が必要です。サーバープロセスに `BEST26_HQ93_AUTH=1`、`BEST26_HQ96_COMBINED=1`、`BEST26_SUBMISSION=1`、`BEST26_SUBMISSION_LIVE=1`、`BEST26_LOCAL_SUPABASE_URL`、`BEST26_LOCAL_SUPABASE_ANON_KEY` と実生成用の環境変数を設定して `npm run dev:next -- 20493` を実行します。Supabaseの公開用キーを使用し、管理用キーは使用しません。初回は隔離DBを作成します。再起動で既存DBを使うときは、サーバー停止とバックアップの後に `BEST26_RETAINED_COMBINED_DB` に既存の `hq96-combined-<PID>` ディレクトリ名を設定してください。

配布対象は `app/`、`lib/`、`public/`、`supabase/migrations/` と、実行時に参照する `content/` 内の承認済み編集原稿・作例・出所台帳、`package*.json`、`next.config.mjs`、`.gitignore`、本READMEです。実行証跡、作業用DB、依存実体、環境ファイル、鍵は配布対象から外します。公開版は独立PostgreSQLを使用し、上記のローカル試遊環境とは分離しています。

提出用入口の `content/` 依存は次のとおりです。

- `hq44-generation-examples.json`
- `hq48-editorial-cards.json`、`hq48-preview-selection.json`、`hq48-review.json`
- `hq64/outputs.json`、`hq64/index.json`、`hq64/select-example.mjs`
- `hq65/integration-review-delta.json`、`hq67/short-reference-decisions.json`、`hq68/verified-originals.json`
- `hq98/owner-examples.json` と `hq98/owner-mechanisms.json` は作業環境向けの参照データです。提出候補では空の配列とオブジェクトを同梱し、承認済みの共通作例を参照します。
- `hq44-evaluation.json`、`hq48-holdout.json` は教育用の除外照合に必要です。生成作例としては使いません。

## 初回統合用の旧入口

AI企業直下から以下を実行して http://127.0.0.1:20266/ を開く。Node.js 24、追加のパッケージは不要。

```powershell
node BEST2026-SNS/app/api/local.mjs
node BEST2026-SNS/lib/server/verify.mjs
node BEST2026-SNS/lib/server/browser.mjs
node BEST2026-SNS/tests/sns02-db.mjs
```

検証コマンドは別々に実行できる。SNS-02の隔離DB試験の依存と手順は `tests/SNS-02-HANDOFF.md`。ブラウザ試験はEdgeヘッドレスを使用し、プロフィールは案件内の一時フォルダに作成して終了時に削除。操作証跡は `evidence/sns01/` に保存する。投稿・生成・いいねはプロセス内の合成データで、再起動すると消える。

## 担当間の接続

- UIは BIZ-PRODUCT が担当する `public/sns03/` を同一オリジンで配信。生成は `POST /api/generate`、投稿は `POST /api/posts`、片側いいねは `PUT /api/posts/:id/like`。生成成功の `mode` は `mock`。投稿・カードにも模擬であることを画面で表示する。
- 共通型は `lib/contracts.d.ts`。API配線は `app/api/handler.mjs`、業務処理と固定応答は `lib/server/`。匿名IDはサーバーで発行し、Cookieで検証。読み取り時は発行しない。公開レスポンスには匿名IDを含めない。利用者状態のあるレスポンスは共有キャッシュ不可。
- 投稿前に `PATCH /api/me` で表示名を設定。派生は `parentId` を渡し、`generationId` を省けば同題・同一AI回答を使い、生成呼出ゼロ。別案生成は親IDを渡して一回まで。投票は希望する最終状態を一つ送る。
- この旧入口は同じHTTP境界のメモリストアです。提出候補は上記のNext.jsと隔離永続DBを使用します。

## 確認結果

二つの独立したHTTPセッションで、生成と公開の再送、片側いいねの移動と解除、並行更新後も一票、同題派生、第三者削除拒否、親の削除後の派生保持、模擬504を確認。Edge 360pxで新規お題から公開、別セッションで左右にいいね、右欄が空の派生、独立URLと共有欄まで確認した。SNS-02の隔離DDL試験も再実行して成功。

公開版のHTTPS応答とGLM設定を確認済みです。正式メール認証と育成機能の実モデル品質改善効果は未確認です。上記ローカル試験は外部サービスへ接続しません。
