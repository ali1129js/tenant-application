import type { ReactNode } from "react";

interface Props {
  label: ReactNode;
  /** Existing control id. Without one, the label wraps its single control. */
  htmlFor?: string;
  children: ReactNode;
  className?: string;
  invalid?: boolean;
}

/** Shared label and control layout for the tenant form and the landlord area. */
export function FormField({ label, htmlFor, children, className, invalid }: Props) {
  const classes = ["field", invalid ? "field-invalid" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  if (htmlFor !== undefined) {
    return (
      <div className={classes}>
        <label htmlFor={htmlFor}>{label}</label>
        {children}
      </div>
    );
  }

  return (
    <div className={classes}>
      <label className="field-wrap">
        <span>{label}</span>
        {children}
      </label>
    </div>
  );
}
