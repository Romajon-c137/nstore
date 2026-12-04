export const orderKeys = {
  all: ['orders'] as const,
  lists: () => [...orderKeys.all,'list'] as const,
  list: (customerId:string|null|undefined,companyId?:string|null) => [...orderKeys.lists(),customerId??'guest',companyId??'personal'] as const,
  detail: (orderId:string) => [...orderKeys.all,'detail',orderId] as const,
}
