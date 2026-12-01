// 重ねる画面(ダイアログ)のキーボード操作をそろえる部品(ver 0.9.7)
// - Esc:どこにフォーカスがあっても閉じる(前は、画面の空いたところを押したあとは Esc がきかなかった)
// - Tab:画面の中のボタン・入力欄だけを順に回る(前は、最後のボタンのあと後ろの予定表へ出ていった)
// キーボード・読み上げを使う人のため。

import * as React from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 画面の中で、Tab で移れる部品(見えているものだけ) */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  const list = Array.prototype.slice.call(root.querySelectorAll(FOCUSABLE)) as HTMLElement[];
  return list.filter((el) => el.tabIndex >= 0 && (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0));
}

/**
 * @param dialogRef 画面の箱(role="dialog")
 * @param onEscape  Esc を押したときの動き(削除の確認中なら確認だけ閉じる、など。毎回新しい関数でもよい)
 */
export function useDialogKeys(dialogRef: React.RefObject<HTMLElement>, onEscape: () => void): void {
  const escapeRef = React.useRef(onEscape);
  escapeRef.current = onEscape;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const root = dialogRef.current;
      if (!root) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        escapeRef.current();
        return;
      }
      if (e.key !== 'Tab') {
        return;
      }
      const items = focusableIn(root);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && root.contains(active);
      // 画面の外にフォーカスがあるとき(空いたところを押したあとなど)や、端まで来たときは反対の端へ回す
      if (e.shiftKey && (!inside || active === first || items.indexOf(active as HTMLElement) < 0)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dialogRef]);
}
