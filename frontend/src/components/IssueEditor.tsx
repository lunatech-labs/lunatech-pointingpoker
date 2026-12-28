import './issue-editor.css'
import type { RefObject } from 'react'
import { Check, X } from 'lucide-react'
import { limits } from '../protocol/limits'
import { fieldKey } from './fieldKey'

type Props = {
  text: string
  editing: boolean
  boxRef: RefObject<HTMLTextAreaElement | null>
  onType: (text: string) => void
  onSubmit: () => void
  onCancel: () => void
}

// The editing view; IssuePanel holds its state and press rules.
export function IssueEditor({ text, editing, boxRef, onType, onSubmit, onCancel }: Props) {
  return (
    <div className="issue-editor">
      <textarea
        ref={boxRef}
        rows={1}
        enterKeyHint="done"
        aria-label="Current issue"
        className="issue-editor-field"
        maxLength={limits.issue}
        value={text}
        readOnly={!editing}
        onChange={e => onType(e.target.value)}
        onKeyDown={e => {
          // A capture preventDefault does not stop this handler, so fieldKey drops repeats itself.
          const key = fieldKey(e)
          if (key === 'Enter') onSubmit()
          else if (key === 'Escape') onCancel()
        }}
      />
      <div className="issue-editor-actions">
        <button
          className="button button-primary"
          type="button"
          aria-label="Save issue"
          aria-disabled={!editing || undefined}
          onClick={onSubmit}
        >
          <Check />
          <span className="button-word">Save</span>
        </button>
        <button
          className="button button-secondary"
          type="button"
          aria-label="Cancel editing"
          aria-disabled={!editing || undefined}
          onClick={onCancel}
        >
          <X />
          <span className="button-word">Cancel</span>
        </button>
      </div>
    </div>
  )
}
