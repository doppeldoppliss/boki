import { createBrowserRouter } from 'react-router'
import { Layout } from './components/Layout'
import { HomeScreen } from './screens/HomeScreen'
import { SetupScreen } from './screens/SetupScreen'
import { PlayScreen } from './screens/PlayScreen'
import { RecordsScreen } from './screens/RecordsScreen'
import { NotFoundScreen } from './screens/NotFoundScreen'
import { ExamHomeScreen } from './screens/ExamHomeScreen'
import { ExamPlayScreen } from './screens/ExamPlayScreen'

// 「問題」と「採点・解説」は同じ /play の中で切り替える（出題→回答→採点と解説→次へ を1画面で回す）
// アプリがサブフォルダに置かれても動くように、配置場所（vite.config.ts の base）を基準にする
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'

export const router = createBrowserRouter(
  [
    {
      path: '/',
      Component: Layout,
      children: [
        { index: true, Component: HomeScreen },
        { path: 'setup', Component: SetupScreen },
        { path: 'play', Component: PlayScreen },
        { path: 'records', Component: RecordsScreen },
        { path: 'exam', Component: ExamHomeScreen },
        { path: 'exam/play', Component: ExamPlayScreen },
        { path: '*', Component: NotFoundScreen },
      ],
    },
  ],
  { basename },
)
