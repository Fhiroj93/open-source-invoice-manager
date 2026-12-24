import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { format } from "../../shared/money";
import { api, State, useAction, useData, type Doc } from "./lib";
import Sheet from "./Sheet";

export default function Public({ token }: { token: string }) {
  const { data: d, setData, error } = useData<Doc & { upi: string | null }>(`/public/${token}`);
  const [qr, setQr] = useState("");
  const a = useAction();
  useEffect(() => { if (d?.upi) QRCode.toDataURL(d.upi, { margin: 1, width: 360 }).then(setQr); else setQr(""); if (d) document.title = `${d.number} from ${d.seller.name}`; }, [d]);
  if (error) return <main className="public"><div className="empty"><h1>This link doesn&rsquo;t work</h1><p>{error}. Ask the sender for a new one.</p></div></main>;
  if (!d) return null;
  const answer = (x: string) => a.run(async () => setData(await api(`/public/${token}/answer`, "POST", { answer: x })));
  return <main className="public"><div className="head"><p><State s={d.state} /></p><a className="button" href={`/api/public/${token}/pdf?download=1`}>Download PDF</a></div>
    {d.kind === "quote" && d.state === "sent" && <div className="answer"><p>Would you like to go ahead with this quotation?</p><div className="acts"><button className="primary" disabled={a.busy} onClick={() => answer("accepted")}>Accept quotation</button><button disabled={a.busy} onClick={() => answer("declined")}>Decline</button></div></div>}
    {d.kind === "quote" && d.state === "accepted" && <p className="answer">Accepted. {d.seller.name} can see your answer.</p>}
    {a.error && <p className="error" role="alert">{a.error.message}</p>}
    {d.kind === "invoice" && d.balance > 0 && (d.upi || d.seller.paymentLink) && <div className="answer pay">{qr && <img src={qr} alt={`UPI code to pay ${format(d.balance, d.currency)} to ${d.seller.upiId}`} />}<div><h2>Pay {format(d.balance, d.currency)}</h2>{d.upi && <p>Scan with any UPI app, or pay {d.seller.upiId}. Check that the app shows the right name before you pay.</p>}<div className="acts">{d.upi && <a className="button primary" href={d.upi}>Open UPI app</a>}{d.seller.paymentLink && <a className="button" href={d.seller.paymentLink} rel="noreferrer">Pay online</a>}</div></div></div>}
    <Sheet d={d} /></main>;
}
