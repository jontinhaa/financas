import { useEffect, type RefObject } from 'react'

/** Depois de um envio com erro, leva o foco ao primeiro campo inválido. */
export function useFocusFirstError(
  formRef: RefObject<HTMLFormElement | null>,
  errors: object,
): void {
  useEffect(() => {
    if (Object.keys(errors).length === 0) return
    const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    first?.focus()
  }, [errors, formRef])
}
