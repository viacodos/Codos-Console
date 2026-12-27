import Link from "next/link";

type Props = {
  fields: { label: string; value: string }[];
  error: string;
  busy: boolean;
  action: string;
  loginUrl: string;
  onEdit: () => void;
  onConfirm: () => void;
};

function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus();
}

export default function TransactionReview({
  fields,
  error,
  busy,
  action,
  loginUrl,
  onEdit,
  onConfirm,
}: Props) {
  return (
    <section className="ops-review-step" aria-label="Review transaction">
      <h3 tabIndex={-1} ref={focusHeading}>
        Review transaction
      </h3>
      <dl>
        {fields.map((field) => (
          <div key={field.label} data-total={field.label === "Resulting balance"}>
            <dt>{field.label}</dt>
            <dd>{field.value}</dd>
          </div>
        ))}
      </dl>
      {error && <p role="alert">{error}</p>}
      {error.includes("verify") && (
        <Link className="ops-inline-link" href={loginUrl}>
          Verify your identity and reopen this customer
        </Link>
      )}
      <div className="ops-review-actions">
        <button type="button" disabled={busy} onClick={onEdit}>
          Edit details
        </button>
        <button
          type="button"
          className="ops-btn-primary"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy
            ? "Saving…"
            : action === "topup"
            ? "Confirm top-up"
            : "Confirm " + action}
        </button>
      </div>
    </section>
  );
}
