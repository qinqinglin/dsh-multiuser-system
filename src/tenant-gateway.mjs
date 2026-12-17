/** Expose the current tenant's home to that tenant's Web clients. */

export function apply(ctx, config) {
  const { TypertGatewayService } = ctx.multiuserHost.gatewayService
  class TenantGateway extends TypertGatewayService {
    registerRemoteEvents(source, host) {
      return super.registerRemoteEvents(source, { ...host, home: ctx.tenantHome })
    }
  }
  return ctx.plugin(TenantGateway, config)
}
