import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { type FormulaResult, caretIndex, evaluateFormula, formatAmount, hasNonIntegerMark, isFormula, parseAmount, readDigits, readTyped, typeOnReentry } from '../domain/amount'
import type { Mark } from '../domain/scoring'
import { APP_KEYPAD_ENABLED, KEYPAD_ENTER_LABEL, isKeypadActive, keypadKeepsFocus, refreshKeypad, registerKeypadInput, setKeypadCaret, unregisterKeypadInput, useKeypadField } from './AmountKeypad'
import { caretTailAtPoint, drawFieldCaret } from './fieldCaret'
import { FIELD_DRAG_SLOP_PX } from './keypadTaps'
import { useTouchScreen, useWideScreen } from './device'
import { SETTLE_EVENT, type SettleDetail } from './settleFormula'

interface Props {
  value: number | null
  onChange: (value: number | null) => void
  label: string
  className?: string
  /** 採点後の表示。入力できなくし、mark が 'wrong' なら赤く、'ok' なら緑にする */
  readOnly?: boolean
  mark?: Mark
  /** 入力前に薄く出す案内。金額でない数値（％・個・時間など）の欄で変える */
  placeholder?: string
  /**
   * Enter（スマホのアプリのキーの「入力」も）を押したとき。次のまだ埋めていない欄へ進むのに使う。
   * complete：埋める欄が残っていないとき、解答（採点）してよいか。PCの Enter は true、スマホのキーの「入力」は false
   * （「入力」は答えを欄に入れるだけ。2026-12-12 本人の指摘。docs/plan.md 6章65）
   */
  onEnter?: (complete: boolean) => void
  /**
   * Shift＋↓ か Ctrl＋↓ を押したとき（仕訳で同じ側に行を足す。PCでキーボードだけで解けるように。docs/plan.md 6章53）。
   * 式を打っていたときは、その答えを amount に渡す（onChange とは別に呼ぶと、行を足すほうが答えを上書きして消すため）
   */
  onAddLine?: (amount?: number) => void
  enterKeyHint?: 'next' | 'done'
}

/**
 * 金額の入力欄。数字キーボードを出し、3桁区切りで表示する。
 * 「600*0.2」のように式を打つと、計算した答えを下に出し、Enter（または欄を離れる）でその答えを入れる
 * （PCで電卓の窓と欄を行き来しなくてよいように。2026-12-08 本人の希望。docs/plan.md 6章44）。
 * スマホ（幅768px未満）では、端末のキーボードのかわりにアプリのキー（AmountKeypad）を出し、同じように式を打てる（6章59）。
 * 値の入った欄を一度離れて入り直したら、値の全体を選んだ状態にして、最初に打った数字で置きかえる（2026-12-19 本人の提案。6章84）
 */
export function AmountInput({
  value,
  onChange,
  label,
  className = '',
  readOnly = false,
  mark = null,
  placeholder = '金額',
  onEnter,
  onAddLine,
  enterKeyHint = 'done',
}: Props) {
  const wrong = mark === 'wrong'
  const ok = mark === 'ok'
  // スマホは、アプリのキーで打つ（docs/plan.md 6章59。指で操作する端末だけ：6章60。電卓は 2026-12-13 に外した：6章77）
  const wide = useWideScreen()
  const touch = useTouchScreen()
  const appKeys = APP_KEYPAD_ENABLED && !wide && touch && !readOnly
  const inputRef = useRef<HTMLInputElement>(null)
  // 式の答えを入れたあとに次の欄へ進むとき、入れた答えを知っている新しい onEnter を呼ぶため
  const onEnterRef = useRef(onEnter)
  onEnterRef.current = onEnter
  // 小数点・マイナスを打ったときの知らせ（数秒で消える）
  const [notice, setNotice] = useState(false)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(false), 2500)
    return () => clearTimeout(timer)
  }, [notice])
  // 打ちかけの式（null＝ふつうの数字）。答えが出るまでは value を変えない
  const [formula, setFormula] = useState<string | null>(null)
  const result = formula === null ? null : evaluateFormula(formula)
  // 打ちかけの式（「600*」など）は、打っている途中は知らせない。そのまま Enter を押したときだけ「式が途中です」と出す
  const [triedIncomplete, setTriedIncomplete] = useState(false)
  const showResult = result !== null && ('value' in result || !result.incomplete || triedIncomplete)
  // 日本語入力（全角）で変換が確定する前の文字。確定前に欄の中身を数字に書きかえると、
  // PCで打った数字が二重に入るので、確定するまでは打ったままを出す（2026-12-08 本人の報告）
  const [composing, setComposing] = useState<string | null>(null)
  const composingRef = useRef(false)
  // 直している途中だけ欄に出す文字（先頭の0を落とさない数。「1,000」の 1 を消したあとの「000」など。domain/amount.ts の readDigits。
  // docs/plan.md 6章70）。欄を離れたら消して、ふつうの3桁区切りに戻す
  const [draft, setDraft] = useState<string | null>(null)
  // 外から値が変わったら（行を消した・答えを読み込んだなど）、古い途中の文字を捨てる
  useEffect(() => {
    if (draft !== null && parseAmount(draft) !== value) setDraft(null)
  }, [draft, value])
  // PCで打ったあとに戻すカーソルの位置（カーソルより右にある文字の数。readTyped）。読み直して3桁区切りのカンマが付けかわると、
  // ブラウザがカーソルを右端へ飛ばすので、描き直したあとに同じ数字の左へ戻す（docs/plan.md 6章70）
  const pendingTail = useRef<number | null>(null)
  // 入り直し（docs/plan.md 6章84）：値の入った欄を一度離れて、もう一度入ったら、値の全体を選ぶ。最初に数字を打つと、前の値と置きかわる
  // （前は、前の値に足されて「8,000」が「80,005」になった）。Backspace・矢印・もう一度押す、のどれかで、今までどおり途中を直せる。
  // away：欄を離れている（ほかのタブ・アプリへ切りかえただけのときは、離れたことにしない）。reentry：入り直して、まだ何もしていない
  const awayRef = useRef(true)
  const reentryRef = useRef(false)
  // スマホのキーで、入り直してまだ何も打っていない欄（キーのほうが決める。欄に色を付けて、打つと置きかわることを見せる）
  const keypad = useKeypadField(inputRef)
  const keypadReentry = keypad.reentry
  // スマホで、もう打っている欄の数字を押している指（押した所・なぞった所にカーソルを置く。docs/plan.md 6章85）
  const fieldTouch = useRef<{ id: number; x: number; moved: boolean } | null>(null)
  // 値が変わらないとき（数字でない文字を打ったなど）も描き直して、カーソルを戻す
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  /** 打った文字を読む（数字・式・小数点など）。tail：カーソルより右にある文字の数（右端で打っているときは 0） */
  const accept = (text: string, tail = 0) => {
    setTriedIncomplete(false)
    if (isFormula(text)) {
      setFormula(text)
      setDraft(null)
      return
    }
    setFormula(null)
    if (hasNonIntegerMark(text)) {
      setNotice(true)
      return
    }
    const read = readDigits(text, tail)
    setDraft(read.draft)
    onChange(read.value)
  }
  /** PCの欄に打った・消した文字を読む。deleting：Backspace・Delete で消したとき */
  const acceptTyped = (input: HTMLInputElement, deleting: 'backward' | 'forward' | null) => {
    // 入り直して最初の1打：演算の記号だけなら、前の値を消さずに続ける（「8,000」で ＋ →「8,000+」）
    const reentry = reentryRef.current && formula === null && value !== null
    reentryRef.current = false
    const joined = reentry ? typeOnReentry(formatAmount(value), input.value) : input.value
    const caret = joined === input.value ? (input.selectionStart ?? input.value.length) : joined.length
    const typed = readTyped(text, joined, caret, formula === null ? deleting : null)
    pendingTail.current = typed.tail
    redraw()
    accept(typed.text, typed.tail)
  }
  /** 式の答えを欄に入れる。入れられたら true */
  const commit = (): boolean => {
    if (result === null) return false
    if (!('value' in result)) {
      setTriedIncomplete(true)
      return false
    }
    onChange(result.value)
    setFormula(null)
    return true
  }
  // 解答・提出の前に、打ちかけの式を答えにする（settleFormula.ts。docs/plan.md 6章60）
  const settleRef = useRef((): SettleDetail['result'] => 'none')
  settleRef.current = () => {
    if (formula === null) return 'none'
    return commit() ? 'committed' : 'blocked'
  }
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const settle = (e: Event) => {
      ;(e as CustomEvent<SettleDetail>).detail.result = settleRef.current()
    }
    input.addEventListener(SETTLE_EVENT, settle)
    return () => input.removeEventListener(SETTLE_EVENT, settle)
  }, [])
  /**
   * Enter（アプリのキーの「入力」も。こちらは complete を false にして、最後の欄でも解答しない）。式を打っているときは、答えを入れて、そのまま次の欄へ進む（以前は答えを入れるだけで、
   * 次へはもう一度 Enter だった。2026-12-09 本人の希望で1回に）。入れた答えが画面に入ってから進む（最後の欄なら、その答えで採点するように）。
   * 受けなかったら false
   */
  const pressEnter = (complete = true): boolean => {
    // この欄は打ち終えたので、直している途中の先頭の0を落とす（欄を離れたときにも落とすが、ページにフォーカスがないと、離れた知らせが来ない）
    setDraft(null)
    if (formula !== null) {
      if (commit() && onEnter) window.setTimeout(() => onEnterRef.current?.(complete), 0)
      return true
    }
    if (!onEnter) return false
    onEnter(complete)
    return true
  }
  /**
   * 行を足す（PCの Shift＋↓・スマホのキーの「＋行」）。打ちかけの式は、答えを入れてから足す。足せたら true。
   * 答えが出ない式（「(」だけなど）は、Enter と同じく「式が途中です」を出して止まる
   */
  const pressAddLine = (): boolean => {
    if (!onAddLine) return false
    setDraft(null)
    if (formula === null) {
      onAddLine()
      return true
    }
    if (result === null || !('value' in result)) {
      commit()
      return false
    }
    setFormula(null)
    onAddLine(result.value)
    return true
  }
  const text = composing ?? formula ?? (draft !== null && !readOnly && parseAmount(draft) === value ? draft : value === null ? '' : formatAmount(value))
  // 描き直したあと、カーソルを打った所（同じ数字の左）へ戻す
  useLayoutEffect(() => {
    const tail = pendingTail.current
    if (tail === null) return
    pendingTail.current = null
    const input = inputRef.current
    if (!input || document.activeElement !== input) return
    const at = caretIndex(input.value, tail)
    if (input.selectionStart !== at || input.selectionEnd !== at) input.setSelectionRange(at, at)
  })
  const status = notice
    ? { text: '答えはすべて0以上の整数です。小数点やマイナスは入れられません。', alert: true }
    : result && showResult
      ? statusOf(result, appKeys ? `「${KEYPAD_ENTER_LABEL}」` : 'Enter ')
      : null
  // スマホ：打っている欄の中にも、カーソルの線を出す（前はキーの上の行にだけ出ていた。欄を押して位置を決められるように。docs/plan.md 6章85）
  useLayoutEffect(() => {
    const input = inputRef.current
    if (input) drawFieldCaret(input, text, appKeys ? keypad.tail : null)
  })
  /** スマホ：欄の、押した・なぞった所にカーソルを置く */
  const placeCaret = (input: HTMLInputElement, clientX: number) => {
    const tail = caretTailAtPoint(input, text, clientX)
    if (tail !== null) setKeypadCaret(input, tail)
  }
  // アプリのキーで打てる欄として登録する（描くたびに新しい中身で）。どの欄に打つかは、キーのほうがフォーカスで決める
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!appKeys || !input) return
    registerKeypadInput(input, { label, text, status, type: accept, enter: () => pressEnter(false), ...(onAddLine ? { addLine: pressAddLine } : {}) })
  })
  // 外すのは、キーで打たなくなったとき（採点した）と、欄が消えたとき。消えたあとは ref が空なので、つけたときの欄を覚えておく
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!appKeys || !input) return
    return () => unregisterKeypadInput(input)
  }, [appKeys])
  return (
    <>
      <input
        ref={inputRef}
        type="text"
        inputMode={appKeys ? 'none' : 'numeric'}
        // スマホでアプリのキーを使うときは、端末に「打てる欄」と思わせない（iPhone がキーボードの分だけ画面を動かし、
        // 下に固定したキーの見た目と押せる所がずれるのを防ぐ。2026-12-11。docs/plan.md 6章59）。フォーカスはこれまでどおり受ける
        readOnly={readOnly || appKeys}
        // 「アプリのキーで打つ欄」の印。readonly でも、答えを入れる欄として数える（大問の次の欄など）
        data-keypad={appKeys ? '' : undefined}
        // readonly の欄を押してもフォーカスが入らない端末があっても、キーが出るように（念のため）
        onFocus={(e) => {
          const reentered = awayRef.current
          awayRef.current = false
          // スマホのキーで打つ欄は、キーのほうで受ける（欄は端末に「打てない欄」と思わせているので、選ばない）
          if (!reentered || readOnly || appKeys || value === null || formula !== null) return
          reentryRef.current = true
          e.currentTarget.select()
        }}
        onMouseDown={(e) => {
          if (readOnly || appKeys || e.button !== 0) return
          const input = e.currentTarget
          if (document.activeElement === input) {
            // もう入っている欄をもう一度押した：押した所にカーソルを置いて、途中を直す
            reentryRef.current = false
            return
          }
          // 入り直しの1回目の押しは、カーソルを置かずに全体を選ぶ（ブラウザにまかせると、押した所にカーソルが入って選んだものが外れる）
          if (!awayRef.current || value === null || formula !== null) return
          e.preventDefault()
          input.focus()
        }}
        // スマホ：もう打っている欄の数字を押す・左右になぞると、そこにカーソルが入る（docs/plan.md 6章85）。
        // まだ打っていない欄を押したときは、欄に入るだけ（値が入っていれば全体を選ぶ：6章84。もう一度押すと、押した所に入る）
        onPointerDown={
          appKeys
            ? (e) => {
                if (!isKeypadActive(e.currentTarget)) {
                  fieldTouch.current = null
                  return
                }
                fieldTouch.current = { id: e.pointerId, x: e.clientX, moved: false }
                try {
                  // 指が欄の外へ出ても、なぞりを受けつづける
                  e.currentTarget.setPointerCapture(e.pointerId)
                } catch {
                  // 受けつづけられなくても、欄の上をなぞるあいだは動く
                }
              }
            : undefined
        }
        onPointerMove={
          appKeys
            ? (e) => {
                const t = fieldTouch.current
                if (!t || t.id !== e.pointerId) return
                if (!t.moved && Math.abs(e.clientX - t.x) < FIELD_DRAG_SLOP_PX) return
                t.moved = true
                placeCaret(e.currentTarget, e.clientX)
              }
            : undefined
        }
        onPointerUp={
          appKeys
            ? (e) => {
                const t = fieldTouch.current
                if (!t || t.id !== e.pointerId) return
                fieldTouch.current = null
                placeCaret(e.currentTarget, e.clientX)
              }
            : undefined
        }
        // 画面を縦に送る動きになったら（指が上下に動いた）、カーソルは動かさない
        onPointerCancel={appKeys ? () => (fieldTouch.current = null) : undefined}
        onClick={
          appKeys
            ? (e) => {
                e.currentTarget.focus({ preventScroll: true })
                refreshKeypad()
              }
            : undefined
        }
        data-amount=""
        autoComplete="off"
        enterKeyHint={enterKeyHint}
        aria-label={wrong ? `${label}（まちがい）` : label}
        aria-invalid={wrong || undefined}
        placeholder={readOnly ? '未入力' : placeholder}
        tabIndex={readOnly ? -1 : undefined}
        value={text}
        onCompositionStart={(e) => {
          composingRef.current = true
          setComposing(e.currentTarget.value)
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false
          setComposing(null)
          acceptTyped(e.currentTarget, null)
        }}
        onChange={(e) => {
          const native = e.nativeEvent as InputEvent
          if (composingRef.current || native.isComposing) {
            setComposing(e.target.value)
            return
          }
          acceptTyped(e.target, native.inputType === 'deleteContentBackward' ? 'backward' : native.inputType === 'deleteContentForward' ? 'forward' : null)
        }}
        onBlur={(e) => {
          // スマホで、キーを打つつもりでまわりに触って外れただけなら、何もしない（キーは閉じず、すぐ欄に戻る。docs/plan.md 6章74）
          if (appKeys && keypadKeepsFocus(e.currentTarget, e.relatedTarget)) return
          // ほかのタブ・アプリへ切りかえただけのときは、この欄がページの中ではフォーカスを持ったまま。離れたことにしない
          awayRef.current = document.activeElement !== e.currentTarget
          reentryRef.current = false
          // 直している途中の先頭の0は、欄を離れたら落とす（「0,500」→「500」）
          setDraft(null)
          // 計算できない式のまま離れたら、式を消して前の値にもどす
          if (formula !== null && !commit()) setFormula(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && formula !== null) {
            setFormula(null)
            return
          }
          // 変換を確定する Enter は取らない（keyCode 229 は、確定の Enter が変換の終わりより後に届くブラウザ向け）
          if (readOnly || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
          if (reentryRef.current) {
            const input = e.currentTarget
            const all = input.value !== '' && input.selectionStart === 0 && input.selectionEnd === input.value.length
            if (e.key === 'Backspace' && all && !e.ctrlKey && !e.altKey && !e.metaKey) {
              // 入り直して最初の Backspace は、全部は消さずに、右端の1文字だけ消す（選んだものを外して右端にカーソルを置き、あとはブラウザにまかせる）
              input.setSelectionRange(input.value.length, input.value.length)
              reentryRef.current = false
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
              // カーソルを動かした：今までどおり、途中を直す
              reentryRef.current = false
            }
          }
          // Shift＋↓ または Ctrl＋↓：行を足す（打ちかけの式は答えを入れてから）。Enter とは別のキーにして、解答・「わからない」と取りちがえないように。
          // 画面が動かないよう、ブラウザの動き（文字の選択・スクロール）は止める（2026-12-09 本人の希望。docs/plan.md 6章53）
          if (e.key === 'ArrowDown' && (e.shiftKey || e.ctrlKey) && !e.altKey && !e.metaKey && onAddLine) {
            e.preventDefault()
            pressAddLine()
            return
          }
          if (e.key !== 'Enter') return
          // 押しっぱなしの Enter は受けない（空のまま次の欄へ進み、続けて打った数字がちがう欄に入る。docs/plan.md 6章90）
          if (e.repeat) {
            e.preventDefault()
            return
          }
          // Shift・Ctrl・Alt を押しながらの Enter は何もしない（押しまちがいで次の欄へ進んだり解答したりしないように。
          // 一問一答の Ctrl＋Enter＝「わからない」は、画面のほうで先に受ける）
          if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
            e.preventDefault()
            return
          }
          // 式を打っているときの Enter は、答えを入れて、そのまま次の欄へ進む（以前は答えを入れるだけで、次へはもう一度 Enter だった。
          // 2026-12-09 本人の希望で1回に）。入れた答えが画面に入ってから進む（最後の欄なら、その答えで採点するように）
          if (pressEnter()) e.preventDefault()
        }}
        className={`h-12 min-w-0 rounded-lg px-3 text-right text-base tabular-nums outline-none ${
          wrong
            ? 'border-2 border-rose-500 bg-rose-50 font-bold text-rose-800 placeholder:font-normal placeholder:text-rose-500'
            : ok
              ? 'border-2 border-emerald-500 bg-emerald-50 text-emerald-900'
              : `border border-slate-300 ${keypadReentry ? 'bg-brand-100' : 'bg-white'}`
        } ${readOnly ? '' : 'focus:border-brand-600 focus:ring-2 focus:ring-brand-600/30'} ${appKeys ? 'touch-pan-y' : ''} ${className}`}
      />
      {/* スマホでアプリのキーを出しているときは、答え・知らせはキーの上の行に出す */}
      {status && !appKeys && (
        <span
          role={status.alert ? 'alert' : 'status'}
          className="fixed inset-x-4 bottom-28 z-30 mx-auto max-w-sm rounded-lg bg-slate-800 px-3 py-2 text-center text-sm text-white shadow-lg tabular-nums"
        >
          {status.text}
        </span>
      )}
    </>
  )
}

/**
 * 式の答えの知らせ。打ちかけの式は、そこまでの暫定の値を出す（「4000+」→ 4,000）。
 * マイナスだったことを見せて、欄には符号を外した数を入れる（向きを決める手がかりに。docs/plan.md 6章44）
 */
function statusOf(result: FormulaResult, enter: string): { text: string; alert?: boolean } {
  if (!('value' in result)) return { text: result.error }
  const shown = `＝ ${result.negative ? '−' : ''}${formatAmount(result.value)}`
  const how = result.negative ? `マイナス。${enter}で ${formatAmount(result.value)} を入れる` : `${enter}で入れる`
  return { text: `${shown}（${result.partial ? '式の途中。' : ''}${how}）` }
}
