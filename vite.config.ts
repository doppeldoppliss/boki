/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'

// アプリを置く場所。GitHub Pages では https://<ユーザー名>.github.io/<リポジトリ名>/ のサブフォルダになるので、
// 公開時のビルドで BASE_PATH（例：/boki）を渡す。指定がなければURL直下（/）。
function basePath(value: string | undefined): string {
  const trimmed = (value ?? '').replace(/^\/+|\/+$/g, '')
  return trimmed === '' ? '/' : `/${trimmed}/`
}

const base = basePath(process.env.BASE_PATH)

// いま入っている版が分かるように、ビルドした日時（日本時間）とコミットの番号を画面（記録の「開発用」）に出す。
// 不具合の報告を受けたとき、端末に入っている版に直しが届いているかを確かめる（docs/plan.md 6章79）
function buildStamp(): string {
  const at = new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  let commit = (process.env.GITHUB_SHA ?? '').slice(0, 7)
  if (commit === '') {
    try {
      commit = execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
      // git がない場所では、日時だけ出す
    }
  }
  return commit === '' ? at : `${at}（${commit}）`
}

export default defineConfig({
  base,
  define: { __BUILD_STAMP__: JSON.stringify(buildStamp()) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // public/favicon.svg から pwa-assets.config.ts の設定でアイコンを生成する
      pwaAssets: { config: true },
      manifest: {
        name: '簿記2級 一問一答',
        short_name: '簿記2級',
        description: '日商簿記2級の仕訳・計算を一問一答で解いて復習するアプリ',
        lang: 'ja',
        theme_color: '#0f766e',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: base,
        scope: base,
      },
      workbox: {
        // 問題データはJSに同梱されるので、JS/CSS/HTMLをまとめてキャッシュすればオフラインで全問解ける
        // manifest.webmanifest はプラグインが自分で一覧に足すので、ここには入れない。入れると同じファイルが
        // 版ちがいで2回登録され、サービスワーカーがエラーになって何も保存されない（npm run build が確かめる）
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // 問題・大問セット・模試が増えてJSが2MB（既定の上限）を超えたので、上限を上げる。
        // 上限を超えたファイルは保存されず、通信のない場所で開けなくなる（2026-12-07 時点で約2.2MB、gzipで約0.45MB）
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // JS を、変わる頻度のちがうまとまりに分ける。1本にまとめていると、コードを1行直しただけでも、
        // 端末は問題データごと全部（gzip で約0.6MB）を落とし直す。分けておけば、変わったまとまりだけで済む
        // （コードだけの直しなら約0.07MB）。どのまとまりも最初に読み、サービスワーカーが端末に保存するのは今までどおり
        // （通信のない場所でも全問解ける。npm run build の最後に scripts/check-sw.ts が確かめる）
        codeSplitting: {
          groups: [
            { name: 'q-commercial', test: /[\\/]data[\\/]questions[\\/]commercial[\\/]/ },
            { name: 'q-industrial', test: /[\\/]data[\\/]questions[\\/]industrial[\\/]/ },
            { name: 'sets-drill', test: /[\\/]data[\\/]sets[\\/]drill[\\/]/ },
            { name: 'sets-mock', test: /[\\/]data[\\/](sets[\\/]mock|mocks)[\\/]/ },
            { name: 'vendor', test: /[\\/]node_modules[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts'],
  },
})
