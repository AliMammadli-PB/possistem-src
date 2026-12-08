import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';

type Mode = 'free' | 'code' | 'off';
const groups: Array<[string, string]> = [
  ['reportX', 'X hesabat'],
  ['reportZ', 'Z hesabat (günü bağlamaq)'],
  ['stock', 'Anbar: qalıq, silmə, mal qəbulu, alışı ləğv'],
  ['menu', 'Menyu, xammal və resept yaratmaq'],
  ['tables', 'Masa və zal dəyişiklikləri'],
  ['printer', 'Printer testi'],
  ['payment', 'Abunə ödənişini açmaq'],
];
const modeLabels: Array<[Mode, string]> = [['free', 'Sərbəst'], ['code', 'Xüsusi kodla'], ['off', 'Bağlı']];

export function CustomerAssistantAccess({ customerId, email }: { customerId: string; email?: string | null }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [modes, setModes] = useState<Record<string, Mode> | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [policyMessage, setPolicyMessage] = useState('');
  const url = `/customers/${customerId}/assistant-access`;
  useEffect(() => {
    let current = true;
    void api<{ enabled: boolean; modes?: Record<string, Mode> }>(url).then(result => {
      if (current) { setEnabled(result.enabled); setModes(result.modes ?? null); }
    }).catch(() => {
      if (current) setMessage('Köməkçi icazəsinin vəziyyəti alınmadı.');
    });
    return () => { current = false; };
  }, [url]);

  async function save(value: string | null) {
    if (busy) return;
    setCode('');
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ enabled: boolean }>(url, { method: 'PUT', body: JSON.stringify({ code: value }) });
      setEnabled(result.enabled);
      setMessage(result.enabled ? 'Yeni kod saxlanıldı. Əvvəlki icazələr bağlandı.' : 'Xüsusi giriş söndürüldü.');
    } catch {
      setMessage('Ayar saxlanmadı. Yenidən yoxlayın.');
    } finally {
      setBusy(false);
    }
  }
  async function changeMode(group: string, value: Mode) {
    if (!modes || policyBusy) return;
    const next = { ...modes, [group]: value };
    setPolicyBusy(true);
    setPolicyMessage('');
    try {
      const result = await api<{ modes: Record<string, Mode> }>(`/customers/${customerId}/assistant-policy`, { method: 'PUT', body: JSON.stringify({ modes: next }) });
      setModes(result.modes);
      setPolicyMessage('Saxlanıldı. Kassada dərhal qüvvədədir.');
    } catch {
      setPolicyMessage('Qayda saxlanmadı. Yenidən yoxlayın.');
    } finally {
      setPolicyBusy(false);
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length >= 12) void save(code);
  };
  return <section className="card">
    <h2>Köməkçi və hesabat üçün xüsusi giriş</h2>
    {email && <p>{email}</p>}
    <p>Vəziyyət · {enabled === null ? 'Yoxlanılır' : enabled ? 'Aktiv' : 'Bağlı'}</p>
    <form onSubmit={submit} autoComplete="off">
      <label>Yeni xüsusi kod<input type="password" value={code} onChange={event => setCode(event.target.value)}
        minLength={12} maxLength={128} required autoComplete="new-password" /></label>
      <p className="muted">Ən azı 12 simvol. Kassada bir dəfə “/rules kod” yazılan icazə həmin işçi və kassa üçün müddətsiz qalır; yeni kod saxlamaq və ya xüsusi girişi söndürmək bütün icazələri bağlayır.</p>
      <button className="btn primary" type="submit" disabled={busy || enabled === null || code.length < 12}>Kodu saxla</button>
      {enabled && <button className="btn" type="button" disabled={busy} onClick={() => void save(null)}>Xüsusi girişi söndür</button>}
    </form>
    {message && <p role="status">{message}</p>}
    <h3>Köməkçi nəyi edə bilər</h3>
    <p className="muted">Sərbəst: kod istəmir, yalnız işçinin öz kassa icazəsi lazımdır. Xüsusi kodla: chat-də “/rules kod” yazılmalıdır. Bağlı: köməkçi bunu heç etmir. Kassa 1.10.58 və yenisində işləyir.</p>
    {modes ? <div className="table-wrap"><table>
      <tbody>{groups.map(([group, label]) => <tr key={group}>
        <td>{label}</td>
        <td><select aria-label={label} value={modes[group] ?? 'code'} disabled={policyBusy}
          onChange={event => void changeMode(group, event.target.value as Mode)}>
          {modeLabels.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select></td>
      </tr>)}</tbody>
    </table></div> : enabled !== null && <p className="muted">Qaydalar yüklənmədi.</p>}
    {policyMessage && <p role="status">{policyMessage}</p>}
  </section>;
}
