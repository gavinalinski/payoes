import { handleOrganizationNestedRoute } from "@/lib/api/organizations-nested-routes";

type RouteContext = {
  params: Promise<{ id: string; segments: string[] }>;
};

async function dispatch(request: Request, context: RouteContext) {
  const { id, segments } = await context.params;

  return handleOrganizationNestedRoute(request, id, segments);
}

export async function GET(request: Request, context: RouteContext) {
  return dispatch(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return dispatch(request, context);
}

export async function PATCH(request: Request, context: RouteContext) {
  return dispatch(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  return dispatch(request, context);
}
