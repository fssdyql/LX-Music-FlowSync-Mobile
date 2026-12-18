import MfCatalogPage from '@/fs/MfCatalogPage'
import { useHorizontalMode } from '@/utils/hooks'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
// import { AppColors } from '@/theme'

const BuiltIn = () => {
  const isHorizontalMode = useHorizontalMode()

  return isHorizontalMode
    ? <Horizontal />
    : <Vertical />
}

export default () => <MfCatalogPage mode="charts"><BuiltIn /></MfCatalogPage>
