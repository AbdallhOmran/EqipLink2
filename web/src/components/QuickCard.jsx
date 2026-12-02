export function QuickCard({ icon = '↗', title, body, action, onClick }) {
  return (
    <article className="quickCard">
      <span className="trustIcon violet">{icon}</span>
      <h3>{title}</h3>
      <p>{body}</p>
      <button className="textAction" onClick={onClick}>
        {action} ↗
      </button>
    </article>
  );
}
