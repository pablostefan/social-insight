import { originValidationResponse } from "@modelcontextprotocol/server";

/**
 * Exigência do transporte Streamable HTTP contra DNS rebinding: um pedido com `Origin`
 * de outro site recebe 403. Sem `Origin` (clientes que não são navegador) passa.
 */
export function rejectForeignOrigin(request: Request, publicUrl: string): Response | undefined {
  return originValidationResponse(request, [new URL(publicUrl).hostname]);
}
