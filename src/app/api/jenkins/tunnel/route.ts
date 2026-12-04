import { NextResponse } from "next/server";
import { requireProjectCreator } from "@/lib/requireAdmin";
import { resolvePublicJenkinsUrl } from "@/lib/jenkins";

export async function GET() {
  const session = await requireProjectCreator();
  if (!session) {
    return NextResponse.json(
      { error: "Pipeline creation permission required" },
      { status: 403 }
    );
  }

  const resolved = await resolvePublicJenkinsUrl();
  return NextResponse.json({
    publicUrl: resolved.publicUrl,
    webhookEndpoint: resolved.publicUrl
      ? `${resolved.publicUrl}/github-webhook/`
      : null,
    source: resolved.source,
  });
}
