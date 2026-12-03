export function SaveIndicator({
  state,
  label,
  title,
  onSave,
  describedBy,
}: {
  state: 'saved' | 'saving' | 'dirty' | 'unsaved' | 'error'
  label: string
  title: string
  onSave: () => void
  describedBy?: string
}) {
  return (
    <button
      type="button"
      className="diary-save-indicator"
      data-state={state}
      title={title}
      aria-busy={state === 'saving'}
      onClick={onSave}
      aria-label={label}
      aria-describedby={describedBy}
    >
      <span className="diary-save-dot" aria-hidden="true" />
      <span className="sr-only" role="status">
        {state === 'saved'
          ? '已保存'
          : state === 'saving'
            ? '正在保存…'
            : state === 'error'
              ? '保存失败，可重试'
              : '尚未保存'}
      </span>
    </button>
  )
}
