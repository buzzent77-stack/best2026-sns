# ベスト2026位

「あなたが選ぶベスト2026位」。自由なお題にAIと人が一行ずつ答えるSNSです。左右どちらかにいいねを付け、同題投稿ではAI回答を引き継げます。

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
| `BEST26_ADAPTION_MODEL_ID` | 任意。既定は `gemma-4-31b-it` |

実生成は通常画面の生成ボタンから、サーバーがAdaption Responses APIへお題と生成指示を送ります。指示には同型の承認済み独自作例が最大1件入ります。ブラウザには鍵を渡しません。右欄の回答・表示名・投稿履歴は外部へ送信しません。同題継承は保存済みの左欄を使います。

投稿者名を開くと公開中の投稿を新着順に表示します。本人の変更はマイページから行え、既存投稿にも最新の表示名が反映されます。APIは公開投稿IDを入口に使い、匿名アカウントの内部IDは返しません。

表示名を設定すると、他ユーザーをフォローできます。プロフィールの人数からフォロー・フォロワー一覧を開けます。「フォロー中」には対象ユーザーの公開投稿が表示され、フォロー状態はローカルDBに保存されます。

正式認証のローカル統合には専用Supabaseプロジェクトを使用します。20493で動かす場合は、そのプロジェクトに `http://127.0.0.1:20493/auth?state=…` の戻り先設定が必要です。サーバープロセスに `BEST26_HQ93_AUTH=1`、`BEST26_HQ96_COMBINED=1`、`BEST26_SUBMISSION=1`、`BEST26_SUBMISSION_LIVE=1`、`BEST26_LOCAL_SUPABASE_URL`、`BEST26_LOCAL_SUPABASE_ANON_KEY` と実生成用の環境変数を設定して `npm run dev:next -- 20493` を実行します。Supabaseの公開用キーを使用し、管理用キーは使用しません。初回は隔離DBを作成します。再起動で既存DBを使うときは、サーバー停止とバックアップの後に `BEST26_RETAINED_COMBINED_DB` に既存の `hq96-combined-<PID>` ディレクトリ名を設定してください。

配布対象は `app/`、`lib/`、`public/`、`supabase/migrations/` と、実行時に参照する `content/` 内の承認済み編集原稿・作例・出所台帳、`package*.json`、`next.config.mjs`、`.gitignore`、本READMEです。実行証跡、作業用DB、依存実体、環境ファイル、鍵は配布対象から外します。ローカル試遊専用の接続設定で、ホスティング環境は未構成です。

提出用入口の `content/` 依存は次のとおりです。

- `hq44-generation-examples.json`
- `hq48-editorial-cards.json`、`hq48-preview-selection.json`、`hq48-review.json`
- `hq64/outputs.json`、`hq64/index.json`、`hq64/select-example.mjs`
- `hq65/integration-review-delta.json`、`hq67/short-reference-decisions.json`、`hq68/verified-originals.json`
- `hq98/owner-examples.json` と `hq98/owner-mechanisms.json` は作業環境向けの参照データです。提出候補では空の配列とオブジェクトを同梱し、承認済みの共通作例を参照します。
- この配布版は公開許可済み作例115件を同梱します。内部評価セットと未採用・内部査読データは空の互換ファイルに置き換えています。固定評価データを必要とする教育用の承認・エクスポートは停止しています。

