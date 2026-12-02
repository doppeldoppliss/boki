/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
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
        start_url: '/',
      },
      workbox: {
        // 問題データはJSに同梱されるので、JS/CSS/HTMLをまとめてキャッシュすればオフラインで全問解ける
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
