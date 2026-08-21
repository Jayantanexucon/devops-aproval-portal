This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Change request workflow

The portal uses Jenkins multibranch discovery without allowing a branch push to start an approval automatically:

1. Jenkins builds the pushed branch and sends `CHANGE_AVAILABLE` to `/api/jenkins/webhook`. This creates a draft request only.
2. The branch author signs in at `/change-requests`, writes the change summary, and submits it.
3. The portal triggers that multibranch branch job with `APPROVAL_REQUEST_ID`. Jenkins then sends `APPROVAL_STARTED`, waits for the configured role, and merges after approval.
4. The merge commit contains the request ID. The next branch build sends `CHAIN_CONTINUATION`, so every approver sees the original description and can add feedback.

The project record's `jenkinsJobName` must match `PORTAL_JOB_NAME` in the Jenkinsfile. The branch author's Git commit email must match their Microsoft sign-in email, or they must be assigned to the project team. Approver roles are assigned in the admin workspace.

Replace the testing repository's Jenkinsfile with the portal-aware version in `/Users/jayanta/work/jenkins/approval-spike-2/Jenkinsfile`, then re-index the multibranch job. Jenkins must be able to reach the portal webhook URL, and the portal's `JENKINS_USER`/`JENKINS_TOKEN` must be allowed to build branch jobs. The implementation requests a Jenkins crumb automatically when CSRF protection is enabled.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
