import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { startStorageProtection } from './hooks/useStorageProtection'
import { router } from './router'
import './index.css'

// 学習記録を消さないよう、画面を出す前からブラウザに頼んでおく（docs/plan.md 6章35）
void startStorageProtection()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
