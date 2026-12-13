const LINKS = [
  { label: "LinkedIn", href: "https://www.linkedin.com/in/kaleb-asefa-08a6ab390/" },
  { label: "Telegram", href: "https://t.me/caleb_ag" },
  { label: "Email", href: "mailto:kalebasefa0@gmail.com" },
];

/** Who made Rewind and how to reach them, on one line. */
export function BuiltBy() {
  return (
    <span>
      Built by <b className="font-semibold text-foreground">Kaleb Asefa</b>
      {LINKS.map((l) => (
        <span key={l.label}>
          {" · "}
          <a
            href={l.href}
            {...(l.href.startsWith("http") && { target: "_blank", rel: "noopener noreferrer" })}
            className="underline underline-offset-4 hover:text-foreground"
          >
            {l.label}
          </a>
        </span>
      ))}
    </span>
  );
}
