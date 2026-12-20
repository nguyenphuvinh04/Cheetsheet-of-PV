import { useCallback, useEffect, useState } from 'react'
import api from '../lib/api'

const STORAGE_KEY = 'checksheet:selectedExcelSourceId'
const listeners = new Set()

function readStoredId() {
  try {
    return localStorage.getItem(STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

function writeStoredId(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id)
  } catch {
    // Storage can be disabled; in-memory state still works for this session.
  }
}

/**
 * Shared workbook selection. Every page that reads citizen data must use the
 * same selected Excel file, otherwise the same calendar date in two workbooks
 * looks duplicated in Calendar / Dashboard / WorkLogs.
 */
export function useExcelSource() {
  const [sources, setSources] = useState([])
  const [selectedId, setSelectedId] = useState(readStoredId)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const res = await api.get('/excel/sources')
    const items = res.data.items || []
    setSources(items)
    setSelectedId((prev) => {
      const next = prev && items.some((item) => item._id === prev)
        ? prev
        : (items[0]?._id || '')
      writeStoredId(next)
      return next
    })
    return items
  }, [])

  useEffect(() => {
    refresh().catch(() => {}).finally(() => setLoading(false))

    const syncFromStorage = () => setSelectedId(readStoredId())
    listeners.add(syncFromStorage)
    return () => listeners.delete(syncFromStorage)
  }, [refresh])

  const select = useCallback((id) => {
    writeStoredId(id)
    setSelectedId(id)
    listeners.forEach((fn) => fn(id))
  }, [])

  return {
    sources,
    selectedId,
    selectedSource: sources.find((item) => item._id === selectedId) || null,
    loading,
    refresh,
    select,
  }
}
