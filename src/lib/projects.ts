import { parse } from 'yaml';
import source from '../data/projects.yaml?raw';
import { z } from 'zod';

const Project = z.object({
  name: z.string(),
  url: z.url(),
  description: z.string(),
});

const Projects = z.object({
  projects: z.array(Project).default([]),
});

export type Project = z.infer<typeof Project>;

export function loadProjects(): Project[] {
  return Projects.parse(parse(source) ?? {}).projects;
}
