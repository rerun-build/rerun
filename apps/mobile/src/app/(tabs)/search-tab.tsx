import { useAuth } from '@/auth/AuthProvider'
import { InTab } from '@/components/layout/InTab'
import { SearchScreen } from '@/components/search/SearchScreen'

// A tab stays mounted: another workspace gets a search of its own, not the query or the coworkers of the one before.
export default function SearchTabRoute() {
    const workspace = useAuth().me?.workspace
    return (
        <InTab>
            <SearchScreen key={workspace?.id} />
        </InTab>
    )
}
