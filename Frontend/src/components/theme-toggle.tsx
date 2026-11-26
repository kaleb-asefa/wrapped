import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  };
  return (
    <button
      onClick={toggle}
      aria-label="Toggle theme"
      className="grid size-10 place-items-center rounded-full bg-secondary text-secondary-foreground transition hover:scale-105"
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2 font-bold tracking-tight">
      <span className="flex h-6 items-end gap-0.5">
        {[0, 0.2, 0.4, 0.1].map((d, i) => (
          <span
            key={i}
            className="animate-eq w-1 rounded-full bg-primary"
            style={{ height: "100%", animationDelay: `${d}s` }}
          />
        ))}
      </span>
      <span className="text-lg">
        Wrapped<span className="text-primary">Lab</span>
      </span>
    </div>
  );
}
