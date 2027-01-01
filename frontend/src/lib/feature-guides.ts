export type FeatureGuide = {
  slug: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  appHref: string;
  ctaLabel: string;
  sections: {
    id: string;
    title: string;
    paragraphs: string[];
    example?: string;
  }[];
};

export const FEATURE_GUIDE_IMAGE = "https://mycareeros.in/images/careeros-social-card.jpg";

export const FEATURE_GUIDES = [
  {
    slug: "resume-analysis",
    title: "Resume Analysis and Optimization | CareerOS",
    description: "Review your resume, check its structure and readability, and tailor its wording to a role with editable CareerOS suggestions.",
    h1: "Resume analysis that keeps your experience yours",
    intro: "CareerOS helps you review a resume, make targeted edits and prepare a version for a specific role. You control every change and decide what to share with an employer.",
    appHref: "/resumes",
    ctaLabel: "Open resume workspace",
    sections: [
      {
        id: "review",
        title: "Review structure, readability and content",
        paragraphs: [
          "The resume workspace provides editable sections for your experience, projects, education and skills. Its analysis checks cover structure, readability and content so you can spot areas that may need attention before exporting.",
          "Use the feedback as a review aid. CareerOS does not know details you have not supplied, and a score or suggestion cannot guarantee how an employer or applicant tracking system will evaluate a resume.",
        ],
      },
      {
        id: "tailor",
        title: "Tailor a resume to a role",
        paragraphs: [
          "You can compare your resume with a job description and review suggestions for aligning the wording with the role. Suggestions remain editable in the resume builder; confirm that every statement is accurate before you export or send it.",
        ],
        example: "For a frontend role that asks for React and SQL, you might bring an existing React project higher in the resume. Only mention SQL experience if it is already supported by your own work or skills.",
      },
      {
        id: "export",
        title: "Edit and export when you are ready",
        paragraphs: [
          "Arrange sections, review the preview, then export a PDF or Word document from the workspace. Keep a general version and make a separate tailored copy when you want to prepare for a different opening.",
        ],
      },
    ],
  },
  {
    slug: "job-discovery",
    title: "Job Discovery from Company Boards | CareerOS",
    description: "Explore job listings collected from official company boards, filter opportunities and continue to the employer's application page.",
    h1: "Find opportunities and apply at the source",
    intro: "CareerOS brings supported company-board listings into one searchable workspace. You can narrow the results, review a role and continue to the employer's own application page.",
    appHref: "/jobs",
    ctaLabel: "Explore job opportunities",
    sections: [
      {
        id: "sources",
        title: "Browse listings from supported company boards",
        paragraphs: [
          "CareerOS can collect public openings from configured Greenhouse, Lever and Ashby boards. Coverage depends on the boards connected to CareerOS, so results are not a complete index of every employer or vacancy.",
          "Listings link back to their source. Check the employer page for the latest details and submit your application there; CareerOS does not apply on your behalf.",
        ],
      },
      {
        id: "filters",
        title: "Narrow a search to roles worth reviewing",
        paragraphs: [
          "Search and filter available listings by details such as role, location, level and company. Save a role in your private workspace if you want to revisit it while you prepare.",
        ],
        example: "If you are looking for an entry-level frontend role in Bengaluru, combine the role and location filters, compare the requirements in the source listing, and save the roles you plan to review again.",
      },
      {
        id: "next-step",
        title: "Move from discovery to preparation",
        paragraphs: [
          "Once you find a relevant opening, use its requirements to guide your resume review and skill assessment. Those tools can help you organize preparation; they do not change the employer's criteria or guarantee a response.",
        ],
      },
    ],
  },
  {
    slug: "skill-gap-analysis",
    title: "Skill Gap Analysis for Your Target Role | CareerOS",
    description: "Compare your self-assessed skills with role requirements in CareerOS and identify practical areas to focus on next.",
    h1: "See which skills to focus on for a target role",
    intro: "CareerOS skill gap analysis puts your self-assessed skills beside the requirements for a selected role. Use the comparison to plan learning and revisit your assessment as your experience grows.",
    appHref: "/skills",
    ctaLabel: "Open skill gap analysis",
    sections: [
      {
        id: "compare",
        title: "Compare your skills with role requirements",
        paragraphs: [
          "Choose a target role and record your current levels for relevant skills. CareerOS compares those levels with the role catalog's requirements and groups areas that appear on target, need improvement or have not yet been assessed.",
          "This is a planning aid based on your inputs and the configured role requirements. It is not a hiring decision, certification or guarantee that a role is suitable for you.",
        ],
      },
      {
        id: "example",
        title: "Turn a comparison into a next step",
        paragraphs: [
          "Prioritize one or two gaps that matter for the roles you are pursuing. Update your self-assessment when you have new evidence, such as a project, course or work task that helped you practice the skill.",
        ],
        example: "A frontend engineer may mark React as established and testing as an area to improve. They can choose a small testing exercise, record what they practiced, then reassess instead of trying to study every listed skill at once.",
      },
      {
        id: "connect",
        title: "Connect skills to a learning plan",
        paragraphs: [
          "The result can help you decide what to work on in a CareerOS roadmap. Keep the target role and skill levels current so your plan reflects the direction you are pursuing.",
        ],
      },
    ],
  },
  {
    slug: "learning-roadmaps",
    title: "Learning Roadmaps for Career Roles | CareerOS",
    description: "Build a role-based learning plan in CareerOS, follow ordered topics, track progress and log study time as you learn.",
    h1: "Turn a career goal into a learning roadmap",
    intro: "CareerOS roadmaps organize role-related learning into steps you can follow and track. Your target role and skill gaps help you choose what to focus on; you can adjust your plan as your priorities change.",
    appHref: "/roadmap",
    ctaLabel: "Open career roadmap",
    sections: [
      {
        id: "plan",
        title: "Start with a target role and ordered topics",
        paragraphs: [
          "Select a target role to find a structured path with topics and activities for common career directions. The roadmap is a guide for organizing practice, not a promise that completing steps will produce a job offer.",
        ],
      },
      {
        id: "example",
        title: "Break learning into trackable work",
        paragraphs: [
          "Mark activities as you begin or complete them and log study time. If you have limited time, filter the plan and work on the most relevant next item rather than treating every resource as equally urgent.",
        ],
        example: "For a frontend path, you might work through a JavaScript topic, build a small interface, and then practice testing it. Record each activity so you can see what you have completed and what remains.",
      },
      {
        id: "adapt",
        title: "Adapt the roadmap as your goals change",
        paragraphs: [
          "Review progress alongside your skill assessment. When you change your target role or discover a new gap, update your plan so the next steps fit your current goals.",
        ],
      },
    ],
  },
  {
    slug: "application-tracking",
    title: "Job Application Tracking and Follow-Ups | CareerOS",
    description: "Keep job applications, stages, dates and follow-ups together in a private CareerOS tracker that you update as your search moves forward.",
    h1: "Keep every application and next step organized",
    intro: "CareerOS application tracking gives you one private place to record roles you are pursuing, update their stage and remember upcoming follow-ups. You control the records in your workspace.",
    appHref: "/applications",
    ctaLabel: "Open application tracker",
    sections: [
      {
        id: "record",
        title: "Record an application with the details you need",
        paragraphs: [
          "Add a role and company, then keep useful details such as the application date, current stage and next date together. You can track an opening from saved or applied through assessments, interviews and an outcome.",
        ],
      },
      {
        id: "example",
        title: "Use follow-ups to keep your search moving",
        paragraphs: [
          "Set a reminder date when you have a concrete next action. Update the application after you hear back or complete a step so your list reflects the current state of your search.",
        ],
        example: "After applying for a role, record the date and source link. If you plan to check in next week, add that follow-up date; when an assessment arrives, move the stage forward and note the next deadline.",
      },
      {
        id: "private",
        title: "Keep application records in your account",
        paragraphs: [
          "Application notes and status are part of your authenticated workspace. They are not public job listings and should not be added to public pages or sitemaps.",
        ],
      },
    ],
  },
  {
    slug: "interview-preparation",
    title: "Interview Preparation Practice | CareerOS",
    description: "Practice technical, HR, role and company interview questions in CareerOS, save your sessions and review coaching feedback.",
    h1: "Practice interviews with questions tied to your goals",
    intro: "CareerOS interview preparation lets you practice different question types, write answers in a session and review coaching feedback before your next interview.",
    appHref: "/interviews",
    ctaLabel: "Start interview preparation",
    sections: [
      {
        id: "modes",
        title: "Choose a practice mode",
        paragraphs: [
          "The workspace includes technical, HR, role-based and company-focused practice modes. Choose the kind of conversation you want to prepare for and work through questions at your own pace.",
        ],
      },
      {
        id: "example",
        title: "Practice an answer, then review it",
        paragraphs: [
          "Answer from your own experience and use feedback to identify where more detail, structure or preparation could help. Treat AI feedback as coaching input to evaluate, not as an objective score or a prediction of an interview outcome.",
        ],
        example: "For a behavioral question about a difficult project, outline the situation, your specific actions and what changed. Review whether your answer gives enough context and evidence, then try a clearer version.",
      },
      {
        id: "history",
        title: "Return to saved practice sessions",
        paragraphs: [
          "Sessions and answers are part of your private workspace. Revisit prior practice to see what you want to improve, and avoid including confidential information about an employer or another person in your answers.",
        ],
      },
    ],
  },
] satisfies readonly FeatureGuide[];

export function getFeatureGuide(slug: string): FeatureGuide | undefined {
  return FEATURE_GUIDES.find((guide) => guide.slug === slug);
}

export function getFeatureGuideCanonical(guide: FeatureGuide): string {
  return `https://mycareeros.in/features/${guide.slug}`;
}

export function getFeatureGuideHead(guide: FeatureGuide) {
  return {
    meta: [
      { title: guide.title },
      { name: "description", content: guide.description },
      { property: "og:title", content: guide.title },
      { property: "og:description", content: guide.description },
      { property: "og:type", content: "website" },
      { property: "og:url", content: getFeatureGuideCanonical(guide) },
      { property: "og:image", content: FEATURE_GUIDE_IMAGE },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "CareerOS — your career journey, organized intelligently" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: guide.title },
      { name: "twitter:description", content: guide.description },
      { name: "twitter:image", content: FEATURE_GUIDE_IMAGE },
    ],
    links: [{ rel: "canonical", href: getFeatureGuideCanonical(guide) }],
  };
}
