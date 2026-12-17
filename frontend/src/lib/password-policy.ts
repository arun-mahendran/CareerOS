export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export function getPasswordRequirements(password: string) {
  const requirements = [
    {
      key: "length",
      label: "At least 8 characters",
      met: Array.from(password).length >= PASSWORD_MIN_LENGTH,
    },
    {
      key: "uppercase",
      label: "One uppercase letter",
      met: Array.from(password).some(
        (character) =>
          character.toUpperCase() === character && character.toLowerCase() !== character,
      ),
    },
    {
      key: "special",
      label: "One special character",
      met: /[^\p{L}\p{N}\s]/u.test(password),
    },
  ];

  const score = requirements.filter((requirement) => requirement.met).length;
  const strength =
    password.length === 0 ? "Enter a password" : ["Weak", "Fair", "Good", "Strong"][score];

  return { requirements, score, strength, valid: score === requirements.length };
}
