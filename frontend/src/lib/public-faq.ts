export type PublicFaqItem = {
  question: string;
  answer: string;
};

export const PUBLIC_LANDING_FAQS: readonly PublicFaqItem[] = [
  {
    question: "What is CareerOS?",
    answer:
      "CareerOS is a career workspace for finding opportunities, organizing applications, assessing skill gaps, planning learning, improving resumes, and practicing interviews. It brings those tools together so you can manage your career search in one place.",
  },
  {
    question: "Is CareerOS free to use?",
    answer:
      "CareerOS Free is free forever and includes three free resume analyses, resume editing and downloads, resume version history, job discovery and company insights, general skill gap analysis, learning roadmaps and resources, application tracking, and interview scheduling and reminders.",
  },
  {
    question: "What is included in CareerOS Premium?",
    answer:
      "Premium costs ₹99 as a one-time payment for one month of access with no automatic renewal. It includes everything in Free, unlimited AI resume analysis, job-specific skill gap analysis, and personalized company compatibility. Free resume analyses can also include a target role or job description.",
  },
  {
    question: "Does Premium renew automatically?",
    answer:
      "Premium is a one-time ₹99 payment for one calendar month of access; it does not renew automatically. You can make another one-time payment to extend access.",
  },
  {
    question: "Where does CareerOS find job opportunities?",
    answer:
      "CareerOS imports postings from configured official company boards on Greenhouse, Lever, and Ashby. The background worker syncs boards on a schedule (30 minutes by default), so listings may appear after they are published on the employer’s site.",
  },
  {
    question: "How does AI resume analysis work?",
    answer:
      "When you request an analysis, CareerOS’s AI reviews resume structure, readability, and content, then suggests improvements grounded in the details you provided. Some Premium tools can use a selected job description; AI can miss information and cannot guarantee ATS acceptance or employment.",
  },
  {
    question: "Can I install CareerOS on my devices?",
    answer:
      "You can install CareerOS as a PWA from supported browsers, such as Chrome or Edge on desktop and Android. On iPhone or iPad, open CareerOS in Safari, tap Share, and choose Add to Home Screen.",
  },
  {
    question: "Is my personal information secure?",
    answer:
      "CareerOS requires authentication and applies server-side access checks; with the FastAPI backend, passwords are bcrypt-hashed. When you request an AI feature, the relevant resume or job details are processed by the configured AI provider, and the service worker does not cache sensitive API responses, authentication tokens, personal information, or authenticated HTML.",
  },
];
