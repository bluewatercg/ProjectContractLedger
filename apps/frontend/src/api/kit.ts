import apiClient from './config'

export interface Kit {
  id: number
  name: string
  code: string
  description?: string
  status: 'active' | 'inactive'
  reconciliation_requires_approval: boolean
  is_default?: boolean
  can_approve?: boolean
}

export interface ManagedKit extends Kit {
  userIds: number[]
  approverIds: number[]
}

export const getAllKits = (): Promise<ManagedKit[]> =>
  apiClient.get('/kits').then(res => res.data.data)

export const getUserKits = (userId: number): Promise<Kit[]> =>
  apiClient.get(`/kits/user/${userId}`).then(res => res.data.data)

export const createKit = (data: Omit<ManagedKit, 'id'>): Promise<Kit> =>
  apiClient.post('/kits', data).then(res => res.data.data)

export const updateKit = (id: number, data: Partial<Omit<ManagedKit, 'id'>>): Promise<Kit> =>
  apiClient.put(`/kits/${id}`, data).then(res => res.data.data)
