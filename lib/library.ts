import { Guide } from "./schema";
import docusign from "@/data/guides/docusign.json";
import github from "@/data/guides/github.json";
import gmail from "@/data/guides/gmail.json";
import linear from "@/data/guides/linear.json";
import linkedin from "@/data/guides/linkedin.json";
import slack from "@/data/guides/slack.json";
import spotify from "@/data/guides/spotify.json";
import xero from "@/data/guides/xero.json";

/** Parsed on load, so a bad edit to a guide fails the build and not the reader. */
export const library: Guide[] = [linear, github, linkedin, docusign, gmail, slack, xero, spotify].map((g) => Guide.parse(g));
