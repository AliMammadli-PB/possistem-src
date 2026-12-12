import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import type { Lang } from './types';
import './corek-assistant.css';

type ChatLine = { author: 'operator' | 'assistant'; body: string };

export function CorekAssistant({ sessionToken, lang }: { sessionToken: string; lang: Lang }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = (az: string, ru: string, en: string) => lang === 'ru' ? ru : lang === 'en' ? en : az;
  const title = t('Possistem köməkçisi', 'Помощник Possistem', 'Possistem assistant');

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [lines, busy, error]);

  async function send(input: string) {
    const text = input.trim();
    const chat = window.marketSystem?.corekAssistant;
    if (!text || busy || !chat) return;
    setLines((previous) => [...previous, { author: 'operator', body: text }]);
    setQuestion('');
    setError('');
    setBusy(true);
    try {
      const reply = await chat(sessionToken, text, lang);
      setLines((previous) => [...previous, { author: 'assistant', body: reply.body }]);
    } catch (problem) {
      const message = problem instanceof Error ? problem.message.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '') : '';
      setError(message || t('Köməkçi hazırda cavab vermir.', 'Помощник временно недоступен.', 'The assistant is unavailable.'));
      setQuestion(text);
    } finally { setBusy(false); }
  }
  return <>
    <button className="corek-assistant-launch" type="button" onClick={() => dialog.current?.showModal()} aria-label={title} title={title}>
      <MessageCircle aria-hidden="true" /><span>{t('Köməkçi', 'Помощник', 'Assistant')}</span>
    </button>
    <dialog ref={dialog} className="corek-assistant" aria-labelledby="corek-assistant-title">
      <header><h2 id="corek-assistant-title">{title}</h2>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t('Bağla', 'Закрыть', 'Close')}><X size={18} /></button>
      </header>
      <div ref={scroll} className="corek-assistant-log" role="log" aria-live="polite">
        {!lines.length && <div className="corek-assistant-prompts">
          {[t('Bu gün satış nə qədərdir?', 'Какие продажи сегодня?', 'What were today’s sales?'),
            t('Lisenziyanı necə aktivləşdirim?', 'Как активировать лицензию?', 'How do I activate the licence?'),
          ].map((entry) => <button type="button" key={entry} onClick={() => void send(entry)}>{entry}</button>)}
        </div>}
        {lines.map((line, i) => <p key={i} data-author={line.author}>{line.body}</p>)}
        {busy && <small>{t('Cavab hazırlanır…', 'Готовлю ответ…', 'Preparing an answer…')}</small>}
        {error && <small role="alert">{error}</small>}
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void send(question); }}>
        <input autoFocus value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={800}
          placeholder={t('Sualınızı yazın', 'Напишите вопрос', 'Type your question')} aria-label={t('Sual', 'Вопрос', 'Question')} />
        <button type="submit" disabled={busy || !question.trim()} aria-label={t('Göndər', 'Отправить', 'Send')}><Send size={17} /></button>
      </form>
    </dialog>
  </>;
}
