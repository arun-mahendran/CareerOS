export type PublicFaqItem = {
  question: string;
  answer: string;
};

export const PUBLIC_LANDING_FAQS: readonly PublicFaqItem[] = [
  {
    question: "What is CareerOS?",
    answer:
      "CareerOS (MyCareerOS) is an AI career management platform for job discovery, skill gap analysis, resume improvement, interview practice, and application tracking. It brings these tools together to help you plan and manage your career search.",
  },
  {
    question: "Is CareerOS useful for freshers?",
    answer:
      "Yes. Freshers can use CareerOS to discover jobs, compare their skills with role requirements, build a resume, follow a learning roadmap, prepare for interviews, and organize applications in one tracker.",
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
      "CareerOS's AI resume analyzer reviews resume structure, readability, and content, then suggests improvements grounded in the details you provided. Its ATS resume checker is a five-point completeness checklist, not an employer ATS prediction. Some Premium tools can use a selected job description; AI can miss information and cannot guarantee ATS acceptance or employment.",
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
