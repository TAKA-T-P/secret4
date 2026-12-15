# BGM

対戦画面などで使うBGMです（プロジェクトの作成者が用意したもの）。`js/audio-config.js` で6曲とも有効にしています。

| ファイル | 使う画面 |
|---|---|
| `title.mp3` | タイトル・対戦設定・あそびかた・設定 |
| `setup.mp3` | 交代画面・手札選択 |
| `battle.mp3` | 対戦（対戦中メニューを開いても続ける） |
| `climax.mp3` | 終盤戦（FINAL PHASE）から決着まで |
| `result.mp3` | リザルト |
| `ending.mp3` | エンディング演出（STAGE EX クリア後。約25秒・ループなし。演出は24秒なので、差し替えるときは同じくらいの長さにする） |

- 差し替えるときは同じファイル名で置き換えてください。使わない曲は `js/audio-config.js` の `enabled` を `false` にします。
- ループの範囲は `loopStart`・`loopEnd`（秒）、曲ごとの音量は `volumeMultiplier` で調整できます。
- `index.html` をファイルとして直接開いた場合（`file://`）は、ブラウザの制限でBGMを読み込めません（BGMなしで遊べます）。GitHub Pages などのWebサーバー経由で開いてください。
