/** Mount trusted preset leaves from the Web bundle's module-resolution base. */

export default class TenantPreset {
  static inject = ['agentPresets', 'multiuserHost']
  static [Symbol.for('cordis.group')] = true

  constructor(ctx, config) {
    this.owner = ctx.extend({ baseUrl: ctx.multiuserHost.webBase })
    this.definition = config
  }

  async *[Symbol.for('cordis.init')]() {
    yield await this.owner.agentPresets.register(this.definition)
  }
}
