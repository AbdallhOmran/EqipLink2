export function Panel({ title, body }) {
  return (
    <div className="formCard">
      <span className="eyebrow">EQUIPLINK</span>
      <h2>{title}</h2>
      <p>{body}</p>
    </div>
  );
}
