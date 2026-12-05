import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Eraser,
  Image as ImageIcon,
  Italic,
  List,
  ListOrdered,
  Pilcrow,
  Redo2,
  Sigma,
  Subscript,
  Superscript,
  Table as TableIcon,
  Underline,
  Undo2,
} from 'lucide-react';
import { sanitizeHtml } from '../utils/api';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  label?: string;
}

const MATH_SYMBOLS = ['×', '÷', '±', '≠', '≤', '≥', '½', '⅓', '¼', '¾', '°', 'π', '√', '²', '³'];

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  placeholder = 'Tulis pertanyaan atau teks di sini...',
  minHeightClass = 'min-h-[120px]',
  label,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [showMath, setShowMath] = useState(false);
  const [showImagePrompt, setShowImagePrompt] = useState(false);
  const [imgUrl, setImgUrl] = useState('');
  const lastHtmlRef = useRef<string>(value);

  useEffect(() => {
    if (editorRef.current && value !== lastHtmlRef.current) {
      editorRef.current.innerHTML = sanitizeHtml(value);
      lastHtmlRef.current = value;
    }
  }, [value]);

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    syncContent();
  };

  const syncContent = () => {
    if (!editorRef.current) return;
    const clean = sanitizeHtml(editorRef.current.innerHTML);
    lastHtmlRef.current = clean;
    onChange(clean);
  };

  const insertTable = () => {
    const html =
      '<table><thead><tr><th>Kolom 1</th><th>Kolom 2</th></tr></thead><tbody><tr><td>Data 1</td><td>Data 2</td></tr></tbody></table><p></p>';
    exec('insertHTML', html);
  };

  const insertImage = () => {
    const trimmed = imgUrl.trim();
    if (!trimmed) return;
    if (/^https?:\/\/|^\/|^data:image\//i.test(trimmed)) {
      exec('insertHTML', `<img src="${trimmed.replace(/"/g, '')}" alt="Gambar soal" />`);
    }
    setImgUrl('');
    setShowImagePrompt(false);
  };

  return (
    <div className="border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
      {label && (
        <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300">
          {label}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 p-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <ToolbarBtn title="Tebal (Bold)" onClick={() => exec('bold')}>
          <Bold className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Miring (Italic)" onClick={() => exec('italic')}>
          <Italic className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Garis Bawah (Underline)" onClick={() => exec('underline')}>
          <Underline className="w-4 h-4" />
        </ToolbarBtn>
        <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        <ToolbarBtn title="Urungkan (Undo)" onClick={() => exec('undo')}>
          <Undo2 className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Ulangi (Redo)" onClick={() => exec('redo')}>
          <Redo2 className="w-4 h-4" />
        </ToolbarBtn>
        <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        <ToolbarBtn title="Daftar Poin" onClick={() => exec('insertUnorderedList')}>
          <List className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Daftar Bernomor" onClick={() => exec('insertOrderedList')}>
          <ListOrdered className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Paragraf" onClick={() => exec('formatBlock', 'p')}>
          <Pilcrow className="w-4 h-4" />
        </ToolbarBtn>
        <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
        <ToolbarBtn title="Pangkat Atas (Superscript)" onClick={() => exec('superscript')}>
          <Superscript className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Indeks Bawah (Subscript)" onClick={() => exec('subscript')}>
          <Subscript className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Sisipkan Tabel" onClick={insertTable}>
          <TableIcon className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Sisipkan Gambar" onClick={() => setShowImagePrompt((s) => !s)}>
          <ImageIcon className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Simbol Matematika" onClick={() => setShowMath((s) => !s)}>
          <Sigma className="w-4 h-4" />
        </ToolbarBtn>
        <ToolbarBtn title="Hapus Format" onClick={() => exec('removeFormat')}>
          <Eraser className="w-4 h-4" />
        </ToolbarBtn>
      </div>

      {showMath && (
        <div className="flex flex-wrap gap-1 p-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700">
          {MATH_SYMBOLS.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => exec('insertText', sym)}
              className="px-2 py-1 text-sm font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100"
            >
              {sym}
            </button>
          ))}
        </div>
      )}

      {showImagePrompt && (
        <div className="flex items-center gap-2 p-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700">
          <input
            type="url"
            value={imgUrl}
            onChange={(e) => setImgUrl(e.target.value)}
            placeholder="Tempel URL gambar (https://... atau /src/assets/...)"
            className="flex-1 px-2.5 py-1.5 text-sm rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
          />
          <button
            type="button"
            onClick={insertImage}
            className="px-3 py-1.5 text-xs font-semibold rounded bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
          >
            Sisipkan
          </button>
        </div>
      )}

      <div className="relative">
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={syncContent}
          onBlur={syncContent}
          role="textbox"
          aria-multiline="true"
          aria-label={label || placeholder}
          className={`eduzone-prose p-3 ${minHeightClass} outline-none text-sm text-slate-900 dark:text-slate-100 leading-relaxed`}
        />
        {!value.replace(/<[^>]*>/g, '').trim() && (
          <div className="pointer-events-none absolute top-3 left-3 text-sm text-slate-400">
            {placeholder}
          </div>
        )}
      </div>
    </div>
  );
};

const ToolbarBtn: React.FC<{
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ title, onClick, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    onMouseDown={(e) => {
      e.preventDefault();
      onClick();
    }}
    className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors"
  >
    {children}
  </button>
);
