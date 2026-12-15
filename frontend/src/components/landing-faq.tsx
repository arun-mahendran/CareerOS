import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { Minus, Plus } from "lucide-react";

import { Accordion, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { PUBLIC_LANDING_FAQS } from "@/lib/public-faq";
import "./landing-faq.css";

export function LandingFaq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 id="faq-title" className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">
            Frequently asked questions
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-muted-foreground">
            Everything you need to know about CareerOS.
          </p>
        </div>

        <Accordion
          type="single"
          collapsible
          className="landing-faq mx-auto mt-8 max-w-[780px] border-t border-border/70"
        >
          {PUBLIC_LANDING_FAQS.map(({ question, answer }, index) => {
            const value = `faq-${index + 1}`;
            return (
              <AccordionItem key={question} value={value} className="border-border/70">
                <AccordionTrigger className="group gap-4 py-[18px] text-left text-base font-semibold hover:no-underline focus-visible:relative focus-visible:z-10 focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg:last-child]:hidden">
                  <span>{question}</span>
                  <span
                    aria-hidden="true"
                    className="ml-auto flex size-5 shrink-0 items-center justify-center text-muted-foreground"
                  >
                    <Plus className="size-4 group-data-[state=open]:hidden" />
                    <Minus className="hidden size-4 group-data-[state=open]:block" />
                  </span>
                </AccordionTrigger>
                <AccordionPrimitive.Content className="landing-faq-content text-sm leading-relaxed text-muted-foreground">
                  <p className="pb-4 pr-8">{answer}</p>
                </AccordionPrimitive.Content>
              </AccordionItem>
            );
          })}
        </Accordion>
      </div>
    </section>
  );
}
