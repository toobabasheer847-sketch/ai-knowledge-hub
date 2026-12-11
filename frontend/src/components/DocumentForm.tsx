import { useState, type FormEvent } from "react";
import { FormField } from "./FormField";

interface DocumentFormProps {
  initialTitle?: string;
  submitLabel: string;
  onSubmit: (title: string) => Promise<void>;
  onCancel: () => void;
}

export function DocumentForm({
  initialTitle = "",
  submitLabel,
  onSubmit,
  onCancel,
}: DocumentFormProps) {
  const [title, setTitle] = useState(initialTitle);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || trimmedTitle.length > 255) {
      setError("Enter a title between 1 and 255 characters.");
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await onSubmit(trimmedTitle);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The document could not be saved. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="document-form" onSubmit={(event) => void handleSubmit(event)}>
      {error && (
        <p className="form-alert" role="alert">
          {error}
        </p>
      )}
      <FormField
        id="document-title"
        label="Document title"
        name="title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="e.g. Product strategy notes"
        maxLength={255}
        autoComplete="off"
        autoFocus
        required
      />
      <p className="form-hint">
        You can add a file later. For now, create a document record with a title.
      </p>
      <div className="form-actions">
        <button
          className="button button-primary"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting && <span className="button-spinner" aria-hidden="true" />}
          {isSubmitting ? "Saving…" : submitLabel}
        </button>
        <button
          className="button button-secondary"
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
