import type { CSSProperties, ReactNode } from "react";
import Win98WindowShell from "./Win98WindowShell";

type Win98WindowProps = {
  title: string;
  label: string;
  header?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  initialHeight?: CSSProperties["height"];
};

export default function Win98Window({
  title,
  label,
  header,
  children,
  className,
  contentClassName,
  initialHeight,
}: Win98WindowProps) {
  const windowClassName = className ? `win98-page-window ${className}` : "win98-page-window";
  const bodyClassName = contentClassName ? `win98-window-content ${contentClassName}` : "win98-window-content";

  return (
    <Win98WindowShell
      windowId="page"
      title={title}
      label={label}
      className={windowClassName}
      minWidth={320}
      minHeight={220}
      initialHeight={initialHeight}
      closeAction={{ href: "/" }}
    >
      {header === undefined && (
        <div className="win98-menu-bar" aria-label="Window menu">
          <span><u>F</u>ile</span>
          <span><u>E</u>dit</span>
          <span><u>V</u>iew</span>
          <span><u>H</u>elp</span>
        </div>
      )}
      {header}
      <div className={bodyClassName}>{children}</div>
    </Win98WindowShell>
  );
}
