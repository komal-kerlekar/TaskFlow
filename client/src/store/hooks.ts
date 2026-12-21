import { useDispatch, useSelector } from 'react-redux'
import type { AppDispatch, RootState } from './index.ts'

/**
 * Typed react-redux hooks bound to this app's store.
 *
 * Use these instead of the plain `useDispatch`/`useSelector` so components get
 * full inference without per-call generics or `any`:
 *
 *   const user = useAppSelector((state) => state.auth.user)
 *   const dispatch = useAppDispatch()
 */
export const useAppDispatch = useDispatch.withTypes<AppDispatch>()
export const useAppSelector = useSelector.withTypes<RootState>()
