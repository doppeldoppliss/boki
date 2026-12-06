# 簿記2級 一問一答アプリ

日商簿記2級に、開発者本人が **2027年3月中に合格する**（ネット試験は3月4日〜31日。2月28日の統一試験は受けられれば受ける）ための学習アプリ。利用者は簿記の知識がないので、問題の正しさと解説のわかりやすさを最優先する。

- 仕様書：[docs/spec.md](docs/spec.md)
- 開発方針（仕様書を補う決定事項）：[docs/plan.md](docs/plan.md)
- 本試験の大問別の構造：[docs/exam-structure.md](docs/exam-structure.md)

## 守ること

- **スキーマを勝手に変えない。** 問題データの形は [src/domain/types.ts](src/domain/types.ts) が正（仕様書「問題形式とデータ構造」＋方針書2章B）。変えるときは仕様書・方針書・全問題データをあわせて直し、ユーザーに確認してから。
- **問題を追加・修正したら必ず `npm run validate` を通す。** エラーは必ず直す。警告は1件ずつ中身を確認し、問題ないと判断したものだけ残す。
- **問題文は本試験・市販問題集・日商のサンプル問題から写さない。** 論点だけを参考に、文章も数値もオリジナルで作る。
- **スマホ（幅375px）での操作性を最優先する。** PCでも使えるようにする。
- **2027年改定ラベル（`removed2027` / `changed2027`）を該当問題に必ず付ける。** 判断基準は方針書「2027年改定ラベルの判断基準」。紙の手形・小切手 → `removed2027`、リース・支払家賃/支払地代 → `changed2027`。
- 学習記録の保存処理は `src/storage/` に1か所にまとめる（後でクラウド同期に差し替えるため）。画面から Dexie を直接触らない。
- 採点・復習箱のロジックは `src/domain/` に画面から独立した純粋関数で書き、必ず Vitest のテストを付ける。

## 問題データ

- 置き場所：`data/questions/<field>/<topic>.json`（1ファイル＝1論点、中身は問題の配列）。`topic` は [data/topics.json](data/topics.json) の id。
- 勘定科目は [data/accounts.json](data/accounts.json)（日商の標準・許容勘定科目表に合わせる）にある名前だけを使う。
- ID は `C-`（商業）/`I-`（工業）＋論点の略号＋連番（例：`C-FIXED-001`、`I-MAT-001`）。一度使ったIDは変えない・再利用しない。出題をやめるときは `status: "retired"`。
- 新しく作った問題は `status: "draft"`。別コンテキストでのブラインド解き直しで答えが一致したものだけ `verified` にする（下の「ブラインド解き直し」）。`status` を手で `verified` に書き換えない。
- 修正したら `meta.updatedAt` を更新し、`meta.rev` を +1 する。`verified` だった問題は `status` を `draft` に戻し、`meta.verifiedBy` / `verifiedAt` を消して、解き直しからやり直す（コミット済みの `verified` 問題を rev を上げずに変えると validate がエラーにする）。
- 問題ファイルの書式は [scripts/lib/format.ts](scripts/lib/format.ts) の形にそろえる（テストで確認している）。
- 仕訳の勘定科目の選択肢は、第1問向けは8つ、第4問(1)向けは6つ。正解の科目は必ず含める。
- 金額はカンマなしの整数で保存する（画面では3桁区切りで表示）。
- **数字は暗算できる小ささにする（電卓不要）。** 金額は100〜9,000程度（3〜4桁）、有効数字は1〜2桁（例：備品600、累計額360、売却200）。割合・期間も暗算できるものにする（10％、20％、耐用年数5年、月割は6か月など）。工業簿記の計算も同じ（例：単価20円、変動費12円、固定費8,000円）。
- 数字を小さくしても論点は削らない。月割、端数の指示、借方・貸方差異の判定などは本試験どおりに問う。1〜2桁の金額は機械チェックが効きにくいので避ける。
- 解説は3〜5文、知識ゼロでも分かる言葉で。正解の科目名と金額は解説の中にも書く（validate が食い違いを警告する）。`note` に関連論点を書く。
- 1つの資料から複数の問いを出すときは、全問に同じ `groupId`（例：`G-PROC-001`）と同じ `context`（共通の資料）を付ける。同じ資料の問いは問題データの順に続けて出るが、復習では期日が来た問いだけが出ることもあるので、どの問いも「前の問いの答えを使わず、資料だけで解ける」形にする。資料はスマホ1画面に収まるよう、1行を全角20字ほどまで、全体を5〜8行にする。
- 数値問題の `formula` は、問題文の数字をそのまま使って書く（割合は `0.05`、月割は `*6/12` のように）。割り切れない計算には使えないので、数字は割り切れるように作る。

## ブラインド解き直し（draft → verified）

1. `npm run blind-export`：正解・解説を抜いた問題を `blind/questions.json` に書き出す（`-- --topic <id>` や `-- --id <ID>` でしぼれる）。
2. 別コンテキストのサブエージェントに `blind/questions.json` だけを読ませて解かせ、`blind/answers.json` に答えを書かせる。`data/questions/` を読ませない。作問した会話の内容も渡さない。
3. `npm run blind-compare`：照合結果を見る。一致したら `npm run blind-compare -- --write` で `verified` に更新する。
4. 不一致・解答者の指摘（doubt）があった問題は、両方の解き方を比べて原因を判断し、問題文か正解を直して（rev +1）、1からやり直す。指摘が的外れだと判断できたときだけ `--include-doubted` で更新する。

`blind/` は作業用で、コミットしない。

## コマンド

- `npm run dev`：開発サーバー
- `npm run validate`：問題データの機械チェック（エラーがあれば終了コード1）
- `npm run build`：validate＋型チェック＋本番ビルド（PWA含む）
- `npm run typecheck`：型チェックのみ
- `npm test`：Vitest
- `npm run blind-export` / `npm run blind-compare`：ブラインド解き直し

## 構成

- `data/`：問題データとマスタ（画面コードと分離）
- `src/domain/`：型・採点（`scoring.ts`）・復習箱（`leitner.ts`）・出題選び（`session.ts`）・大問でのしぼり込み（`examPart.ts`）・集計（`stats.ts`）・記録の形と書き出し/読み込み（`records.ts`）。すべて純粋関数＋テスト
- `src/data/`：問題データの読み込み口
- `src/storage/`：学習記録の保存。画面は `repo`（`StudyRepo` インターフェース）だけを使う。実装は `dexieRepo.ts`
- `src/hooks/`：記録をまとめて読み込むフック
- `src/screens/`、`src/components/`：画面
- `scripts/`：validate・blind-export・blind-compare（中身のロジックは `scripts/lib/` の純粋関数＋テスト）
- `.github/workflows/deploy.yml`：main への push で GitHub Pages へ自動公開（テスト → build → 公開）

## 公開（GitHub Pages）

- URLはサブフォルダ（`/<リポジトリ名>/`）になる。置き場所は `vite.config.ts` の `base`（環境変数 `BASE_PATH`、なければ `/`）で決まり、ルーターとPWAの設定もそれに従う。画面のリンクやファイルの参照に、`/` から始まる絶対パスを直接書かない（ルーターの `Link` / `navigate` を使う）。
- リポジトリは公開設定。メールアドレス・本名などの個人情報、秘密の値をコミットに入れない（作者のメールは GitHub の noreply アドレスを使う）。
