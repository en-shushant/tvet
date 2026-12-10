import { useEffect, useRef } from 'react';
import { editorHtml, sanitize } from '../../utils/letterRich.js';

const TOOLS = [
  ['bold', 'format_bold', 'Bold'], ['italic', 'format_italic', 'Italic'], ['underline', 'format_underlined', 'Underline'],
  null,
  ['justifyLeft', 'format_align_left', 'Align left'], ['justifyCenter', 'format_align_center', 'Centre'],
  ['justifyRight', 'format_align_right', 'Align right'], ['justifyFull', 'format_align_justify', 'Justify'],
  null,
  ['insertUnorderedList', 'format_list_bulleted', 'Bullet list'], ['removeFormat', 'format_clear', 'Clear formatting'],
];

/**
 * The wording of a letter, edited as it will print: bold, italics, underline, colour, alignment and
 * bullets. The value is the small HTML subset from utils/letterRich.js; whatever is pasted in is cut down to it.
 */
export default function LetterEditor({ value, onChange, label, disabled }) {
  const ref = useRef(null);
  const last = useRef('');

  useEffect(() => {
    const el = ref.current; if (!el) return;
    const html = editorHtml(value);
    if (sanitize(el.innerHTML) !== sanitize(html)) { el.innerHTML = html; }
    last.current = sanitize(html);
  }, [value]);

  const emit = () => {
    const html = sanitize(ref.current.innerHTML);
    if (html !== last.current) { last.current = html; onChange(html); }
  };
  const run = (cmd, arg) => {
    ref.current.focus();
    document.execCommand('styleWithCSS', false, true);
    document.execCommand(cmd, false, arg);
    emit();
  };

  return (
    <div className="lt-rich">
      {!disabled && (
        <div className="lt-tools" role="toolbar" aria-label="Format the wording">
          {TOOLS.map((t, k) => t === null
            ? <span key={k} className="lt-sep" />
            : <button key={t[0]} type="button" title={t[2]} aria-label={t[2]} onMouseDown={e => e.preventDefault()} onClick={() => run(t[0])}>
                <span className="material-icons-round" aria-hidden="true">{t[1]}</span>
              </button>)}
          <label className="lt-colour" title="Text colour">
            <span className="material-icons-round" aria-hidden="true">format_color_text</span>
            <input type="color" defaultValue="#000000" aria-label="Text colour" onChange={e => run('foreColor', e.target.value)} />
          </label>
        </div>
      )}
      <div ref={ref} className="lt-surface" contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
        onInput={emit} onBlur={emit}
        onPaste={e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} />
    </div>
  );
}
