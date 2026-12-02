export function Empty({ title, body, action, onClick }) {
  return (
    <div className="emptyState">
      <span>◌</span>
      <h3>{title}</h3>
      <p>{body}</p>
      <button className="secondaryButton" onClick={onClick}>
        {action}
      </button>
    </div>
  );
}
