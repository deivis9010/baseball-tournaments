import type { ExecutionContext, Type } from '@nestjs/common';

function notUsed(): never {
  throw new Error('fake ExecutionContext: not used by the guards');
}

/**
 * A fake `ExecutionContext` for the route `method` of `controller`, holding `request`. The guards
 * only read the handler and class (for the metadata) and `switchToHttp().getRequest()`.
 */
export function routeContext(controller: Type<unknown>, method: string, request: object): ExecutionContext {
  const handler: unknown = Reflect.get(controller.prototype as object, method);
  if (typeof handler !== 'function') throw new Error(`expected ${method} to be a method`);
  const context: Partial<ExecutionContext> = {
    getHandler: () => handler,
    getClass: <T>() => controller as Type<T>,
    switchToHttp: () => ({ getRequest: () => request as never, getResponse: notUsed, getNext: notUsed }),
  };
  return context as ExecutionContext;
}
