# Alarm Response Dashboard (Metro Water, synthetic)

> Synthetic data modelled on a real security operation. No real organisation, place, provider or person.

A monitoring dashboard for a security response centre. It gives security operations managers and leadership one place to see how the alarm response process is performing, so they know where to act: where patrol capacity goes, whether response targets are met, and where incidents happen.

## Pages
- **Executive overview**: external patrol spend, response time against the KPI target, and site safety, each with a deep dive.
- **Operations review**: the response centre's flow, from alarms received to closed remotely or dispatched, then when, why, where, and how long each patrol takes.
- **How it works**: the terms and rules behind every number, so everyone reads the dashboard the same way.

Click a bar segment to filter that part, or a bar's label to filter the whole bar; every chart follows. The Filters drawer sets the period, operating area, provider and shift.

## Run locally
```bash
npm install
npm run dev
```
Then open http://localhost:3000.

Built with Next.js, with an AI agent (Claude Code) as a pair analyst and developer.
