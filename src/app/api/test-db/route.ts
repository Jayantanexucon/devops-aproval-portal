import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { getAllJobsWithStatus } from "@/lib/jenkins";

export async function GET() {
  await connectDB();
  const jobs = await getAllJobsWithStatus();

  return NextResponse.json({
    mongoConnected: true,
    jenkinsJobs: jobs.map((j: any) => j.name),
  });
}