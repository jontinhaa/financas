import { Redirect } from 'expo-router'

/** Endereço do widget e do atalho: abre o Início já com o lançamento novo. */
export default function NewEntryLink() {
  return <Redirect href={{ pathname: '/', params: { lancar: '1' } }} />
}
