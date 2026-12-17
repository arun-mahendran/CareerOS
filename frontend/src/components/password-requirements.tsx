import { Check, Circle } from "lucide-react";
import { getPasswordRequirements } from "@/lib/password-policy";

export function PasswordRequirements({ password }: { password: string }) {
  const { requirements, score, strength } = getPasswordRequirements(password);
  const strengthColor =
    score === 3
      ? "text-emerald-600 dark:text-emerald-400"
      : score === 2
        ? "text-amber-600 dark:text-amber-400"
        : "text-muted-foreground";
  const barColor =
    score === 3 ? "bg-emerald-500" : score === 2 ? "bg-amber-500" : "bg-muted-foreground/40";

  return (
    <div className="password-requirements mt-2" aria-live="polite">
      <ul className="grid grid-cols-1 items-center gap-x-3 gap-y-1.5 text-xs leading-[14px] text-muted-foreground sm:grid-cols-2">
        {requirements.map(({ key, label, met }) => {
          const Icon = met ? Check : Circle;
          return (
            <li
              key={key}
              className={
                met
                  ? "flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
                  : "flex items-center gap-1.5"
              }
            >
              <Icon
                aria-hidden="true"
                className="size-3.5 shrink-0"
                strokeWidth={met ? 2.5 : 1.75}
              />
              <span>{label}</span>
            </li>
          );
        })}
      </ul>
      <div className="password-strength mt-1.5 min-h-[13px]">
        {password.length > 0 && (
          <div
            role="status"
            className="flex items-center gap-2"
            aria-label={`Password strength: ${strength}`}
          >
            <div className="flex flex-1 gap-1" aria-hidden="true">
              {requirements.map(({ key }, index) => (
                <span
                  key={key}
                  className={`h-1 flex-1 rounded-full ${index < score ? barColor : "bg-muted"}`}
                />
              ))}
            </div>
            <span className={`text-[11px] font-medium leading-[13px] ${strengthColor}`}>
              {strength}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
