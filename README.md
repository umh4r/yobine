# Chibi Call v0.6.0

日本語で会話できる Discord Bot です。通常のボイスチャンネル（VC）で1人が `/join` を実行すると、同じVCの参加者全員に返答します。途中参加者も操作不要です。既定の音声認識・会話生成・合成はローカルで動作します。

## Docker で開始する

Docker Engine と Docker Compose v2.24.0 以上、または対応する Docker Desktop を使います。Linux コンテナを使用します。PC に Node.js、npm、Python、FFmpeg をインストールする必要はありません。Node.js v26.15.1 はコンテナ内に含まれます。初回はイメージ、依存パッケージ、モデルの取得にインターネット接続が必要です。

ZIP を展開し、`compose.yaml` のある `chibi-call` フォルダーでターミナルを開きます。

### Discord 接続なしの音声テスト（任意）

次のコマンドを順に実行します。`demo` の終了コードが 0 なら成功です。2行目で生成済み WAV を PC にコピーします。既存の同名ファイルは更新されます。

```sh
docker compose up --build demo
docker compose cp demo:/app/output/chibi-demo.wav ./chibi-demo.wav
```

デモは Bot のトークンやマイクを使用しません。モデルは初回に約111 MBを取得し、Bot とデモで共有する名前付きボリュームに保存します。PC 上の既存の `models/` は自動インポートされません。

### サーバーでの通話

1. [Discord Developer Portal](https://discord.com/developers/applications) の OAuth2 URL ジェネレーターで `bot` と `applications.commands` を選択します。「チャンネルを表示」「接続」「発言」を指定し、生成された URL で Bot を対象サーバーに招待します。招待済みなら省略できます。
2. `.env.example` を `.env` にコピーし、必須の2項目を設定します。Bot ページのトークンを `DISCORD_TOKEN`、開発者モードでコピーしたサーバー ID を `GUILD_ID` に入力してください。トークンは公開しないでください。
3. 全員で使用する場合は `ALLOWED_USER_ID` を設定しません。以前の `.env` に個人 ID を登録していた場合は該当行を削除するか空欄にします。旧バージョンからの移行時は Bot の旧プロセスを停止してください。v0.5.0 以前の `characters.json` は書式が異なります。「プロフィール」の項目に合わせて書き直してください。以前の `/model` と `/character` コマンドは起動時にサーバーから削除します。
4. 参加者に音声認識の対象とデータ送信先を案内して、次のコマンドを実行します。

```sh
docker compose up --build bot
```

「同じVCの人全員に自動応答します」「準備完了」の表示後に、通常のVCへ参加し、同じサーバーで `/join` を実行します。挨拶の再生終了後に1人ずつ話してください。終了は `/leave`、プロセス停止は Ctrl+C です。

| 操作 | コマンド |
| --- | --- |
| バックグラウンドで起動 | `docker compose up -d --build bot` |
| ログの確認 | `docker compose logs -f bot` |
| 設定変更後の再起動 | `docker compose up -d --force-recreate bot` |
| コンテナを停止・削除してモデルを保持 | `docker compose --profile demo down` |
| 型チェック、Lint、テスト | `docker compose run --rm --build check` |

Bot の起動に受信用ポートの公開は不要です。Discord への発信と音声用 UDP 通信が可能なネットワークを使用してください。`.env` はイメージに含めず、実行時に Bot にだけ渡します。`docker compose config` の出力には認証情報が含まれる場合があります。内容を公開しないでください。

### グループ通話の仕様

- 対象サーバーでコマンドの使用権限を持つメンバーなら誰でも開始できます。同時接続は1つのVCです。通常の会話に個人 ID や個別の参加コマンドは不要です。別のVCの人とBotは音声認識の対象外です。
- 最初の通話管理者は `/join` の実行者です。管理者が退出すると残っている参加者の1人に操作権を移します。通話中の `/join` で自分が管理者か確認できます。最後の人が退出すると自動切断します。手動終了、設定変更、停止、読み上げは管理者が操作します。
- 音声認識と履歴は話者ごとに分離します。退出時には本人の履歴と待機中の発話を破棄します。**音声応答は同じVCの全員に聞こえます。** Bot に直接呼びかけていない会話にも反応します。途中参加者にもVCの説明欄などで自動応答を案内してください。
- 最後に話した人の発話だけに返答します。返答の再生が始まる前に誰かが続けて話すと、それまでの発話と生成中の返答は破棄します。Bot の再生中・再生直後約180ミリ秒の音声は除外します。
- 既定モデルはローカルの `chibi-llm` です。`CHAT_DEFAULT` に外部 API を指定すると参加者の認識文、各自の履歴、`CHAT_SYSTEM_PROMPT` の内容が設定先に送信され、利用料金が発生する場合があります。設定変更前に参加者に説明してください。外部モデルを使用しない場合は `CHAT_DEFAULT=chibi-llm` のままにします。
- 個人専用に戻す場合のみ `ALLOWED_USER_ID` に本人の ID を設定して Bot を再作成してください。

### Docker と会話モデルの接続先

コンテナの `127.0.0.1` はコンテナ自身を指します。PC 上で動かしている Ollama や LM Studio などのサーバーには、`127.0.0.1` の代わりに `host.docker.internal` を指定して接続します。Discord に接続するだけならモデル設定の変更は不要です。

LM Studio のサーバーをポート 1234 で起動している場合の `.env` の例です。`my-model` は LM Studio に表示されるモデル ID に変更してください。

```dotenv
CHAT_API_BASE_URL=http://host.docker.internal:1234/v1
CHAT_API_MODELS=my-model
CHAT_DEFAULT=api:my-model
CHAT_SYSTEM_PROMPT=日本語の音声通話です。返事は自然な話し言葉で短く一、二文。
```

Ollama の場合は `OLLAMA_BASE_URL=http://host.docker.internal:11434/v1` を指定します。編集後は `docker compose up -d --force-recreate bot` で Bot を再作成してください。Bot を起動せずに確認する場合は、同じ項目を `-e` で渡してデモを実行します。

```sh
docker compose run --rm -e CHAT_API_BASE_URL=http://host.docker.internal:1234/v1 -e CHAT_API_MODELS=my-model -e CHAT_SYSTEM_PROMPT=返事は短く一、二文。 demo node /app/src/demo.ts --model=api:my-model
```

Docker Desktop では、PC 側のサーバーが `127.0.0.1` だけで待ち受けていても接続できます（macOS で確認）。Linux の Docker Engine では、サーバーをコンテナから届くアドレスで待ち受けてください。LM Studio は「ローカルネットワークでサーブ」を有効にし、Ollama は `OLLAMA_HOST=0.0.0.0` を設定します。PC の外にあるサーバーには HTTPS の URL を指定してください。

## PC 上で直接起動する場合（開発用）

Docker で起動する場合は Node.js の導入と npm コマンドを省略できます。開発環境は Node.js v26.15.1 と TypeScript 7.1.2 です。

[Node.js v26.15.1](https://nodejs.org/en/download/archive/v26.15.1) をインストールし、展開した `chibi-call` フォルダーで実行します。nvm を使用する場合はフォルダー内で `nvm install` と `nvm use` を実行します。`node -v` の表示が `v26.15.1` であることを確認してください。

```sh
npm ci
npm run demo
```

既定の構成では初回に Hugging Face から約 111 MB のモデルと辞書を取得します。パッケージに記録されたサイズと SHA-256 を検証して `models/` に保存します。Bot の起動時も同じ処理を行います。検証に成功したファイルは再利用します。

デモは「好きな食べ物は何？」を合成し、Discord 用の Opus に変換してから、音声認識、会話生成、音声合成を行います。実行したフォルダーに質問と返答を収録した `chibi-demo.wav` を出力します。再実行で同名のファイルを更新します。Discord 接続やマイク入力は使いません。`.env not found` の表示はデモでは無視できます。

## 名前・口調・声

Bot の名前は yobine（読みはヨビネ）で、プロフィールは1つです。通話ごとに選択できるのは口調と声です。

通話中は通話管理者だけが変更できます。設定の確認や同じ項目の再選択では、再生と履歴を維持します。変更時は処理中の返答と再生を停止します。口調を変更すると会話履歴を消去し、声だけの変更では履歴を維持します。

| 操作 | Discord コマンド |
| --- | --- |
| ダウナー口調で開始 | `/join tone:downer voice:mio` |
| 現在の設定を確認 | `/style` |
| 丁寧な口調に変更して挨拶を再生 | `/style tone:polite preview:true` |
| 声だけ変更 | `/style voice:yamato` |
| 現在の口調の挨拶を再生 | `/style preview:true` |

- 口調はフランク（casual）、穏やか（calm）、ダウナー（downer）、丁寧（polite）、元気（bright）です。声は mio と yamato の2種類です。
- `/join` で省略した項目は `.env` の `TONE`、`VOICE` から取得します。TONE が空なら `characters.json` の `defaultTone` を使用します。`/style` で省略した項目は現在値を維持します。選択は通話終了まで有効です。
- 口調によって文体、話速、挨拶が変わります。挨拶と `/say` は会話モデルを経由せず、選択した声と速度で指定文を再生します。試聴も同室の全員に聞こえます。

### 名前

名前は `characters.json` の先頭で指定します。

```json
"name": "yobine",
"reading": "ヨビネ",
"heard": ["予備根", "予備ね", "呼び根"]
```

- `name` は表示と会話に使う名前、`reading` は読み上げ用のカタカナです。英字の名前は音声合成が読めないので、合成の直前に読みに置き換えます。挨拶と `/say` にも適用します。
- 音声認識は呼びかけを「予備ね」「呼び根」のように書くことがあります。`reading` のカタカナとひらがな、任意の `heard`（2〜16文字、16件まで）に登録した表記を名前に統一します。認識結果に別の表記が出たら追加してください。
- chibi-llm は見慣れない名前を正しく名乗れません（ヨビネの正答は36回中9回）。ローカルモデルにはモデルが復唱できる内部名「ハル」を渡し、返答の内部名を `name` に戻します。発話中の単独の「ハル」も名前として扱います。外部 API には `name` をそのまま送信します。

### プロフィール

年齢・一人称・性格・好みは `characters.json` の先頭で指定します。

```json
"age": "二十歳",
"firstPerson": "わたし",
"personality": "明るく落ち着いていて、やさしい",
"likes": "猫、音楽",
"dislikes": "朝早く起きること",
"defaultTone": "casual"
```

`age`、`firstPerson`、`personality`（性格）、`likes`（好きなもの）、`dislikes`（苦手なもの）は chibi-llm が学習したキャラクターカードの項目で、すべて必須です。カードは「名前は…、年齢は…、一人称は…、口調は…、性格は…、好きなものは…、苦手なものは…。」の一文になります。年齢は漢数字、好みは「、」区切りの名詞で短く書くと反映されやすくなります。`defaultTone` は口調を指定しないときに使う口調の ID です。v0.5.0 以前の `characters` は使用しません。

### 口調の追加

独自の口調は `tones` 内に項目を追加します。`label` は表示名、`style` は文体、`greeting` は日本語の挨拶、`speed` は話速（0.8〜1.2）です。**文体は「落ち着いた丁寧語（〜です、〜ですね、〜でしょうか）」のように、説明のあとに語尾の例を全角括弧で二、三個並べてください。** chibi-llm は語尾の例がある書式で学習しており、例がないと口調がほぼ反映されません（丁寧口調の返答は語尾の例なしで18件中1件、ありで18件中18件）。口調は1〜25件、ID は英小文字・数字・ハイフン・アンダースコアで1〜32文字です。

任意の `endings` には生成文の文末を補正する規則を登録できます。例は `"endings": { "好きだよ。": "好きです。" }` です。句点や感嘆符、疑問符を含む文末に最も長く一致する規則を一度だけ適用します。語句は置換前後とも24文字以内、最大32件です。短すぎる規則は意図しない語にも一致するので、文節単位の登録を推奨します。補正後の文を合成し、履歴に使用します。挨拶と `/say` は補正対象外です。文体に語尾の例を書けば、通常は `endings` なしで口調がそろいます。

編集時は JSON の項目間にカンマを入れて保存し、Bot を再起動します。口調の表示名と ID は Discord の候補になります。プロフィールと口調の説明を会話モデルに渡すのは chibi-llm の使用時だけです。Ollama と外部 API には `.env` の `CHAT_SYSTEM_PROMPT` を送信します。

### Discord 接続なしで試聴する

最初のコマンドは全口調の挨拶をローカルで合成し、`chibi-tones.wav` に保存します。次のコマンドはダウナー口調の会話生成から音声合成までを検証します。

```sh
npm run demo -- --tones --voice=mio
npm run demo -- --tone=downer --voice=mio --model=chibi-llm
```

## 会話モデルの選択

音声認識と音声合成はローカルで処理します。会話モデルは `.env` の `CHAT_DEFAULT` で指定し、Bot の起動中は変わりません。変更する場合は `.env` を編集して Bot を再起動します。Discord のコマンドでは変更できません。`/join` の応答に使用中のモデルを表示します。

| 使用するモデル | `.env` の設定 |
| --- | --- |
| 標準モデル（既定） | `CHAT_DEFAULT=chibi-llm` |
| 軽量モデル | `CHAT_DEFAULT=chibi-llm:int4` |
| Ollama のモデル | `OLLAMA_MODELS=qwen2.5:3b`、`CHAT_DEFAULT=ollama:qwen2.5:3b`、`CHAT_SYSTEM_PROMPT` |
| OpenAI 互換 API のモデル | `CHAT_API_MODELS=my-model`、`CHAT_DEFAULT=api:my-model`、`CHAT_SYSTEM_PROMPT` |

### 追加設定不要のモデル

- `chibi-llm` は従来の int8 モデルです。会話モデルの容量は約 71 MB です。
- `chibi-llm:int4` は同じモデルの軽量な量子化バージョンです。約 42 MB です。

指定したローカルモデルは起動時に取得・初期化します。事前にデモで取得する場合は次のコマンドを実行します。

```sh
npm run demo -- --model=chibi-llm:int4
```

### chibi-llm の返答の調整

chibi-llm は 6670 万パラメータの小型モデルで、学習時と同じ形の入力でないと性能が出ません。Bot は次の処理で入力を学習時の形に合わせ、返答を選びます。

- キャラクターカードを学習データと同じ7項目・同じ順序で書きます。口調は語尾の例つきで渡します。
- 認識文の文末に句点を補います。音声認識は文末の記号を省くことがあり、学習時の発話は記号で終わります。
- 生成の上限をモデルの既定値（64トークン）に戻し、上限で途切れた文と連続する同じ文を除きます。
- 返答を最大3候補まで生成して選びます。話題がつながり、問題のない候補が出た時点で打ち切ります。「わからないよ」というはぐらかし、同じ語の堂々巡り、前の返答の焼き直し、聞かれていない自己紹介、名前を聞かれて名乗らない返答は選びません。会話生成は1返答あたり平均約0.5秒です（1候補なら約0.3秒）。
- サンプリングの温度を 0.7 から 0.6 に下げ、複数ターンでの脱線を減らしています。

候補数と温度は `src/inference.ts` の `CANDIDATES` と `TEMPERATURE`、評価の基準は `src/reply.ts` で変更できます。モデルの知識と記憶は変わりません。作品名や予定などの事実、数ターン前の内容は苦手です。外部 API のモデルには句点の補完と名前の統一だけを適用します。

### Ollama を使う

[Ollama](https://ollama.com/) を Bot と同じ端末で起動し、使用するモデルを取得します。例では [Qwen2.5 3B](https://ollama.com/library/qwen2.5) を使用します。

```sh
ollama pull qwen2.5:3b
```

`.env` 内の該当項目を編集し、Bot を再起動します。

```dotenv
OLLAMA_MODELS=qwen2.5:3b
OLLAMA_BASE_URL=http://127.0.0.1:11434/v1
CHAT_DEFAULT=ollama:qwen2.5:3b
```

`npm run demo -- --model=ollama:qwen2.5:3b` で Discord に接続せずに確認できます。モデルの初期ロードでタイムアウトする場合は `CHAT_TIMEOUT_MS=60000` などに増やしてください。

### OpenAI 互換 API を使う

[Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) に対応したサーバーを指定できます。ローカルサーバーの設定例です。`my-model` は利用するサーバーのモデル ID に変更してください。

```dotenv
CHAT_API_BASE_URL=http://127.0.0.1:1234/v1
CHAT_API_MODELS=my-model
CHAT_API_KEY=
CHAT_DEFAULT=api:my-model
```

OpenAI API を利用する場合は `CHAT_API_BASE_URL=https://api.openai.com/v1` を指定し、利用可能なモデル ID と API キーを手元の `.env` に設定します。Bot がベース URL に `/chat/completions` を追加します。HTTP はループバックアドレスと `host.docker.internal` でのみ利用できます。認証は Bearer 方式で、`CHAT_API_KEY` は `api:` の接続先にのみ使用します。画像、ツール呼び出し、ストリーミングには対応していません。

### システムプロンプト

`ollama:` と `api:` のモデルに送るシステムプロンプトは、`.env` の `CHAT_SYSTEM_PROMPT` に全文を記載します。Bot は記載した文面だけを送信し、何も追加しません。未設定の場合、これらのモデルでは起動時にエラーになります。chibi-llm は学習したキャラクターカードで動作するため、この項目を使用しません。

```dotenv
CHAT_SYSTEM_PROMPT="名前はyobine、一人称はわたし。\n日本語の音声通話です。返事は自然な話し言葉で短く一、二文。記号や解説は不要です。"
```

- 改行は `\n` で記載します。改行や `#` を含む場合は値を二重引用符で囲みます。編集後は Bot を再起動します。
- キャラクターの名前、性格、口調、返答の長さ、モデル固有の指定（思考量など）もすべてここに記載します。`characters.json` のプロフィールと口調の説明は送信しません。
- `/join` と `/style` の口調は、これらのモデルではシステムプロンプトを変更しません。挨拶、話速、語尾の置き換えには反映します。
- 以前のバージョンから移行する場合は、`.env.example` の `CHAT_SYSTEM_PROMPT` の行を `.env` にコピーすると、以前の既定（フランクな口調）と同じ文面になります。

### データ送信と料金

- `OLLAMA_MODELS` と `CHAT_API_MODELS` には複数のモデルをカンマ区切りで登録できます。使用するのは `CHAT_DEFAULT` に指定した1つです。設定の編集後は再起動してください。
- `ollama:` と `api:` の指定中は、認識した発話、直近最大3往復の会話、`CHAT_SYSTEM_PROMPT` の内容を指定先に送信します。音声データ、Discord ユーザー ID、Bot トークンは会話 API に送信しません。`/say` と開始時の挨拶も会話 API を使用しません。
- 外部サービスでは利用料が発生する場合があります。データ保存条件を確認し、個人用の運用では `ALLOWED_USER_ID` を設定してください。デモにも指定した API が使用されます。ローカルのみで試す場合は `npm run demo -- --model=chibi-llm` を指定してください。
- 接続先のエラー時は別のモデルへ自動転送しません。API の待機時間は既定30秒、設定範囲は1000〜120000ミリ秒です。変更・停止時に進行中の HTTP リクエストを中止します。送信済みのデータや発生済みの料金は取り消せません。

## Discord で通話する（PC 直接起動用）

1. [Discord Developer Portal](https://discord.com/developers/applications) で専用のアプリを作成します。Bot ページでトークンを発行し、手元に保管します。トークンはチャットや Git に貼り付けないでください。
2. Installation で Guild Install を有効にします。スコープは `bot` と `applications.commands`、Bot の権限は View Channels、Connect、Speak を選択します。インストールリンクからテスト用サーバーに追加します。管理者権限や Privileged Gateway Intents は不要です。
3. Discord のユーザー設定で「詳細設定 → 開発者モード」を有効にし、サーバーのメニューからサーバー ID をコピーします。チャンネル ID やアプリケーション ID とは異なります。
4. `.env.example` を同じフォルダーに `.env` としてコピーし、`DISCORD_TOKEN` と `GUILD_ID` に値を入力します。個人専用にする場合は `ALLOWED_USER_ID` に自分の Discord ユーザー ID を入力します。空欄ならサーバーのコマンド利用者が開始できます。
5. 次のコマンドで起動し、「準備完了」の表示を待ちます。対象サーバーに専用コマンドが登録されます。同一アプリの同名コマンドは更新されます。

```sh
npm start
```

通常のボイスチャンネルに参加し、同じサーバーで `/join` を実行します。選択した口調の挨拶の再生が終わってから、日本語で短く話してください。通話中はターミナルを開いたままにします。終了時は `/leave`、プロセス終了は Ctrl+C です。

| コマンド | 動作 |
| --- | --- |
| `/join` | 開始者のいるボイスチャンネルに接続。任意の tone と voice オプションで口調と声を選択 |
| `/style` | 口調と声を表示または変更。preview で挨拶を試聴 |
| `/say text:おはよう` | 日本語テキストを100文字まで読み上げ。通話中の再生確認用 |
| `/stop` | 発話の収集、返答の再生を停止。生成途中の結果を破棄し、会話履歴をリセット |
| `/leave` | 通話終了。最後の参加者または Bot の退出時も終了 |

## 通話の仕様とプライバシー

- サーバー1件、同時に1通話、複数人の参加に対応します。DM 通話とステージは対象外です。
- 音声は Discord 経由で通信します。音声認識と音声合成は Bot を実行する端末内で処理します。会話生成は選択したモデルで処理します。Bot は通話音声や会話本文をファイルやログに保存しません。話者ごとに最大3往復の履歴をメモリに保持します。`/say` の入力は Discord のコマンドとして送信されます。
- 会話は交互に発話する方式です。応答の再生中と再生直後の約0.18秒は音声入力を無視します。連続発話は約12秒までです。既定は700ミリ秒の無音で発話終了です。途中で区切られる場合は `.env` の `SILENCE_MS` を 1000 などに変更します。範囲は350〜2000です。既定の声は `VOICE=mio` で、`yamato` も選択できます。設定変更後は再起動してください。
- 小型の会話モデルなので、誤認識や不自然な返答があります。雑談向けです。口調や性格の再現度は会話モデルと発話内容に依存します。
- 音声受信については [@discordjs/voice](https://discord.js.org/docs/packages/voice/main) が安定動作を保証していません。ライブラリの標準 DAVE 対応を使用しています。

## 困ったとき

| 症状 | 確認項目 |
| --- | --- |
| モデルの取得失敗 | Node.js のバージョンと Hugging Face への通信を確認し、`npm run demo` を再実行。プロキシ環境では Node.js の `NODE_USE_ENV_PROXY=1` と HTTPS_PROXY も確認 |
| コマンドが表示されない | 起動ログ、GUILD_ID、アプリの Guild Install、applications.commands、利用者のアプリコマンド使用権限を確認 |
| Bot が接続できない | チャンネル個別の権限、定員、UDP 通信、サーバーミュートの有無を確認 |
| 音声応答がない | `/say` で再生経路を確認。再生できる場合は発話者のマイク・ミュート、Bot のサーバースピーカーミュート、通話中の雑音を確認。切断時は再度 `/join` |
| 音声処理が遅い | 短い発話で確認。生成中に `/stop` を実行すると結果は破棄されますが、計算の完了まで新規の発話は処理されません |

## TypeScript の開発と検証

本体・推論 Worker・テストを TypeScript 7.1.2 に統一しています。Node.js v26.15.1 が型情報を除去して `.ts` を直接実行します。事前ビルドは不要です。Node.js の実行時には静的な型チェックが行われないため、変更後は `npm run check` を実行してください。

| コマンド | 検証内容 |
| --- | --- |
| `npm run typecheck` | TypeScript の厳格な型チェック。ファイルの出力なし |
| `npm run lint` | [oxlint](https://oxc.rs/docs/guide/usage/linter) による静的解析。Promise の扱い漏れなど、型情報を使うルールを含む |
| `npm test` | 音声変換、発話区間、通話の状態管理、コマンド、設定、名前の変換、返答の選択、模擬 API のテスト |
| `npm run check` | 型チェック、Lint、テストを順番に実行 |
| `npm run test:models` | 実モデルで音声会話を検証。WAV ファイルの保存なし |

型チェックと Lint には `npm ci` でインストールする開発依存パッケージが必要です。Lint のルールは `.oxlintrc.json` で設定し、警告もエラーとして扱います。実モデルのテストは `.env` を自動で読み込みません。シェルに設定された環境変数は適用されます。テストに Discord への接続は含みません。

### 実装の構成

- `src/bot.ts` が起動、Discord への接続、コマンドの登録を行います。`src/config.ts` は `.env` の検証と会話モデルの決定、`src/commands.ts` はスラッシュコマンドの定義です。
- `src/controller.ts` がコマンドの実行と入退室を1件の通話に反映します。`src/call.ts` は話者ごとの受信と会話履歴、応答する発話の選択、再生、切断処理を担当します。
- `src/audio.ts` が受信 Opus を 16 kHz モノラルに復号し、24 kHz の合成音声を 20 ミリ秒単位の Opus に変換します。`src/vad.ts` は受信した音声から発話の区間を切り出します。`src/pcm.ts` はサンプリング周波数などの定数です。
- `src/conversation.ts` が音声認識、会話生成、音声合成をつないで1回の応答を作ります。`src/chat.ts` は会話 API との通信、`src/reply.ts` は認識文と生成文の整形、返答候補の評価を担当します。
- `src/engine.ts` と `src/worker.ts` がローカル推論を別スレッドで実行します。`src/models.ts` はモデル取得、`src/inference.ts` は音声認識・ローカル会話生成・音声合成を担当します。
- `src/presets.ts` が `characters.json` を検証します。`src/persona.ts` は口調と声の選択、キャラクターカードの作成、名前の表記の変換を担当します。
- `src/types.ts` は会話、推論、Worker 通信の共通型です。`src/demo.ts` は Discord 接続なしの音声デモです。
- テストは `test/` に対象のファイルごとに分けています。`test/helpers.ts` は通話と会話 API の模擬です。

新規コードでは相対インポートに拡張子 `.ts` を付け、型専用のインポートに `import type` を使用します。`tsconfig.json` の `erasableSyntaxOnly` で [Node.js が直接実行できる構文](https://nodejs.org/api/typescript.html) に制限しています。

`tsconfig.json` の `skipLibCheck` で、依存パッケージが同梱する型定義ファイル自体の検査を省略しています。Discord の依存ライブラリ（`@sapphire/shapeshift` 4.0.0）の型定義が、現行の `@types/node` にない型名を参照しているためです。`src/` と `test/` のコードは、依存パッケージの型を使って従来どおり検査します。

参考資料は [逆瀬川さんの紹介記事](https://nyosegawa.com/posts/chibi-tts-and-chibi-yomi/)、[chibi-runtime](https://github.com/simulacra-inc/chibi-runtime)、[Discord の Bot 開発ガイド](https://docs.discord.com/developers/quick-start/getting-started) です。配布 ZIP はモデルと依存ライブラリを含みません。

## ライセンス

Chibi Call のソースコードは [Apache License 2.0](LICENSE) で提供します。

依存ライブラリとモデルは配布 ZIP に含めず、インストール時と初回起動時に取得します。それぞれのライセンスが適用されます。

| 対象 | ライセンス |
| --- | --- |
| [chibi-runtime](https://github.com/simulacra-inc/chibi-runtime) 0.1.0 | Apache-2.0 |
| [discord.js](https://github.com/discordjs/discord.js) 14.28.1、@discordjs/voice 0.19.2 | Apache-2.0 |
| [opusscript](https://github.com/abalabahaha/opusscript) 0.0.8 | MIT |
| 間接的に導入されるパッケージ | Apache-2.0、MIT、0BSD |
| モデル [chibi-asr](https://huggingface.co/simulacra-inc/chibi-asr)、[chibi-tts](https://huggingface.co/simulacra-inc/chibi-tts)、[chibi-yomi](https://huggingface.co/simulacra-inc/chibi-yomi)、[chibi-llm](https://huggingface.co/simulacra-inc/chibi-llm) | Apache-2.0 |

chibi-llm は LLM-jp の [llm-jp-3-150m-instruct3](https://huggingface.co/llm-jp/llm-jp-3-150m-instruct3)（Apache-2.0）を改変したモデルです。Docker イメージには依存ライブラリが入ります。イメージを再配布する場合は、`node_modules` 内の各パッケージの LICENSE を削除しないでください。外部 API や Ollama のモデルを使用する場合は、各サービスとモデルの利用条件に従ってください。
