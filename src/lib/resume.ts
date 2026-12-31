import { parse } from 'yaml';
import source from '../data/resume.yaml?raw';
import { z } from 'zod';

/** A start or end date: a month (2015-05) or a season (Fall 2012). */
const period = z
  .string()
  .regex(
    /^(\d{4}-(0[1-9]|1[0-2])|(Spring|Summer|Fall|Winter) \d{4})$/,
    'expected YYYY-MM or a season like "Fall 2012"',
  );

const Profile = z.object({
  network: z.string(),
  username: z.string(),
  url: z.url(),
  /** Include on the printed resume (it's always on the web page). */
  print: z.boolean().default(true),
});

const Role = z.object({
  company: z.string(),
  via: z.string().optional(),
  title: z.string(),
  location: z.string(),
  start: period,
  end: period.optional(),
  highlights: z.array(z.string()).min(1),
  details: z.array(z.string()).default([]),
  stack: z.array(z.string()).default([]),
});

const Education = z.object({
  institution: z.string(),
  credential: z.string(),
  location: z.string(),
  start: period,
  end: period.optional(),
});

const Resume = z.object({
  basics: z.object({
    name: z.string(),
    headline: z.string(),
    location: z.string(),
    email: z.email(),
    phone: z.string().optional(),
    website: z.url(),
    profiles: z.array(Profile),
  }),
  summary: z.string(),
  experience: z.array(Role),
  education: z.array(Education),
  interests: z.string().optional(),
});

export type Resume = z.infer<typeof Resume>;
export type Role = z.infer<typeof Role>;

/** Parses and validates resume.yaml; a schema error fails the build. */
export function loadResume(): Resume {
  // The `yaml` package keeps YYYY-MM as a string, so dates need no coercion.
  return Resume.parse(parse(source));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

const isMonth = (p: string) => /^\d{4}-\d{2}$/.test(p);

/** "2015-05" -> "May 2015"; seasons ("Fall 2012") are shown as written. */
export function formatPeriod(p: string): string {
  if (!isMonth(p)) return p;
  const [year, month] = p.split('-').map(Number);
  return `${MONTHS[month - 1]} ${year}`;
}

/** Machine-readable value for <time datetime>: the month, or a season's year. */
export function periodDatetime(p: string): string {
  return isMonth(p) ? p : p.slice(-4);
}
