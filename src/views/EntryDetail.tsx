import { useState, useCallback, useRef, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useEntry, useCreateEntry, useUpsertSection, useUploadPhoto, useDeletePhoto, useAddTaggedItem, useDeleteTaggedItem, useUpdateEntryDate, useEntryExists, useAdjacentEntries } from '../hooks/useEntries'
import { useTrips, useAddEntryToTrip, useRemoveEntryFromTrip } from '../hooks/useTrips'
import { useBabyMilestones, useCreateBabyMilestone, useDeleteBabyMilestone, PREGNANCY_MILESTONES, FIRST_YEAR_MILESTONES } from '../hooks/useBaby'
import { useFamilyPostForEntry, useCreateFamilyPost, useUpdateFamilyPost, useDeleteFamilyPost } from '../hooks/useFamilyFeed'
import { useUser } from '../hooks/useUser'
import { useUpdateMedia } from '../hooks/useMedia'
import { formatDateHeading, getStorageUrl, prepareJournalUpload, getTodayString } from '../lib/helpers'
import { DEBOUNCE_SAVE_MS } from '../lib/constants'
import RichTextEditor from '../components/RichTextEditor'
import AddItemSheet from '../components/AddItemSheet'
import BottomSheet from '../components/ui/BottomSheet'
import MediaAttachments from '../components/media/MediaAttachments'
import Lightbox, { type LightboxItem } from '../components/ui/Lightbox'
import { formatDuration, getMediaUrl, sortMedia } from '../lib/media'
import type { EntrySection } from '../types'

/** Returns the first image file found in a paste event's clipboard, or null. */
function getImageFromClipboard(e: ClipboardEvent): File | null {
  const items = e.clipboardData?.items
  if (!items) return null
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      return item.getAsFile()
    }
  }
  return null
}

export default function EntryDetail() {
  const { date } = useParams<{ date: string }>()
  const navigate = useNavigate()
  const { user } = useUser()
  const { data: entry, isLoading } = useEntry(date ?? '')
  const { data: adjacent, isLoading: adjacentLoading } = useAdjacentEntries(date ?? '')
  const prevDate = adjacent?.prev ?? null
  const nextDate = adjacent?.next ?? null
  const createEntry = useCreateEntry()
  const upsertSection = useUpsertSection()
  const uploadPhoto = useUploadPhoto()
  const deletePhoto = useDeletePhoto()
  const addTaggedItem = useAddTaggedItem()
  const deleteTaggedItem = useDeleteTaggedItem()
  const { data: allTrips = [] } = useTrips()
  const addEntryToTrip = useAddEntryToTrip()
  const removeEntryFromTrip = useRemoveEntryFromTrip()
  const { data: babyMilestones = [] } = useBabyMilestones()
  const createBabyMilestone = useCreateBabyMilestone()
  const deleteBabyMilestone = useDeleteBabyMilestone()
  const { data: familyPost, isLoading: familyPostLoading } = useFamilyPostForEntry(entry?.id)
  const createFamilyPost = useCreateFamilyPost()
  const updateFamilyPost = useUpdateFamilyPost()
  const deleteFamilyPost = useDeleteFamilyPost()
  const updateMedia = useUpdateMedia()

  const [isEditing, setIsEditing] = useState(false)
  const [localContent, setLocalContent] = useState('')
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [showAddItem, setShowAddItem] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [pastingPhoto, setPastingPhoto] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [editingPhotos, setEditingPhotos] = useState(false)
  const [showDatePicker, setShowDatePicker] = useState(false)
  const [showMoveSheet, setShowMoveSheet] = useState(false)
  const [moveTarget, setMoveTarget] = useState('')
  const [moveError, setMoveError] = useState<string | null>(null)
  const updateEntryDate = useUpdateEntryDate()
  const { data: moveTargetTaken = false } = useEntryExists(moveTarget && moveTarget !== date ? moveTarget : '')
  const [showTripSheet, setShowTripSheet] = useState(false)
  const [showMilestoneSheet, setShowMilestoneSheet] = useState(false)
  const [customMilestoneTitle, setCustomMilestoneTitle] = useState('')

  // Family feed share state
  const [familyShareOpen, setFamilyShareOpen] = useState(false)
  const [familyCaption, setFamilyCaption] = useState('')
  const [familySelectedPhotos, setFamilySelectedPhotos] = useState<Set<string>>(new Set())
  // Tracked as exclusions so media added after this loads stays shared by default.
  const [familyExcludedMedia, setFamilyExcludedMedia] = useState<Set<string>>(new Set())
  const [familySaving, setFamilySaving] = useState(false)
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false)

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const entryIdRef = useRef<string | null>(null)
  const loadedEntryIdRef = useRef<string | null>(null)
  const pastingRef = useRef(false)

  const today = getTodayString()

  // The same component instance serves every /journal/:date — reset editor
  // state whenever the date param changes. Clearing the pending save timer
  // matters: a stale timer firing after navigation would ensureEntry() on the
  // NEW date and write the old day's content into it.
  useEffect(() => {
    loadedEntryIdRef.current = null
    entryIdRef.current = null
    setLocalContent('')
    setIsEditing(false)
    setSaveStatus('idle')
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
  }, [date])

  // Quick action (/?action=new-entry): open the composer for today right away.
  // Runs after the reset above, so it wins on the first render.
  useEffect(() => {
    if (date !== today || sessionStorage.getItem('kristory-quick-action') !== 'new-entry') return
    sessionStorage.removeItem('kristory-quick-action')
    setIsEditing(true)
  }, [date, today])

  // Load the entry's section content into the editor ONLY when a different
  // entry arrives. Every autosave invalidates ['entry', date] and refetches;
  // resetting the editor content from that refetch (whose HTML is sanitized
  // and may lag the user's typing) is what threw the cursor to the end.
  useEffect(() => {
    if (!entry) {
      entryIdRef.current = null
      return
    }
    entryIdRef.current = entry.id
    if (!user || loadedEntryIdRef.current === entry.id) return
    loadedEntryIdRef.current = entry.id
    const mySection = entry.sections?.find((s: EntrySection) => s.user_id === user.id)
    setLocalContent(mySection?.content ?? '')
  }, [entry, user?.id])

  // Sync family post state when data loads
  useEffect(() => {
    if (familyPost) {
      setFamilyShareOpen(true)
      setFamilyCaption(familyPost.caption ?? '')
      const photoIds = new Set((familyPost.photos ?? []).map(p => p.entry_photo_id))
      setFamilySelectedPhotos(photoIds)
      setFamilyExcludedMedia(new Set((entry?.media ?? []).filter(m => !m.share_to_family).map(m => m.id)))
    } else if (!familyPostLoading) {
      setFamilyShareOpen(false)
    }
  }, [familyPost, familyPostLoading])

  const ensureEntry = useCallback(async (): Promise<string> => {
    if (entryIdRef.current) return entryIdRef.current
    if (!date) throw new Error('No date')
    const newEntry = await createEntry.mutateAsync(date)
    entryIdRef.current = newEntry.id
    return newEntry.id
  }, [date, createEntry])

  const handleContentChange = useCallback(
    (html: string) => {
      setLocalContent(html)
      setSaveStatus('saving')

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      saveTimerRef.current = setTimeout(async () => {
        try {
          const entryId = await ensureEntry()
          if (!user) return
          await upsertSection.mutateAsync({
            entryId,
            userId: user.id,
            content: html,
            entryDate: date!,
          })
          setSaveStatus('saved')
          setTimeout(() => setSaveStatus('idle'), 2000)
        } catch (err) {
          console.error('Failed to save:', err)
          setSaveStatus('idle')
        }
      }, DEBOUNCE_SAVE_MS)
    },
    [ensureEntry, user, date, upsertSection]
  )

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    console.error('[PhotoUpload] onChange fired')
    const files = e.target.files
    if (!files || files.length === 0) {
      console.error('[PhotoUpload] No files selected')
      return
    }
    if (!user) {
      console.error('[PhotoUpload] No user — auth may not be loaded yet')
      setPhotoError('Not signed in. Please reload and try again.')
      return
    }
    if (!date) {
      console.error('[PhotoUpload] No date param')
      return
    }

    console.error(`[PhotoUpload] Starting upload of ${files.length} file(s)`)
    setUploadingPhoto(true)
    setPhotoError(null)
    try {
      console.error('[PhotoUpload] Ensuring entry exists...')
      const entryId = await ensureEntry()
      console.error(`[PhotoUpload] Entry ID: ${entryId}`)

      for (const file of Array.from(files)) {
        console.error(`[PhotoUpload] Resizing ${file.name} (${file.type}, ${file.size} bytes)...`)
        // The capture time comes from EXIF when the photo has it (never waited on; null otherwise).
        const prepared = await prepareJournalUpload(file)
        console.error(`[PhotoUpload] Resized to ${prepared.blob.size} bytes, uploading to Supabase Storage...`)

        await uploadPhoto.mutateAsync({
          entryId,
          entryDate: date,
          userId: user.id,
          ...prepared,
        })
        console.error('[PhotoUpload] Upload + DB insert succeeded')
      }
    } catch (err) {
      console.error('[PhotoUpload] FAILED:', err)
      const message = err instanceof Error ? err.message : 'Upload failed'
      setPhotoError(message)
    }
    setUploadingPhoto(false)
    e.target.value = ''
  }

  const pasteImage = useCallback(
    async (file: File) => {
      if (pastingRef.current) return
      if (!user) {
        setPhotoError('Not signed in. Please reload and try again.')
        return
      }
      if (!date) return

      pastingRef.current = true
      setPastingPhoto(true)
      setPhotoError(null)
      try {
        const entryId = await ensureEntry()
        const prepared = await prepareJournalUpload(file)
        await uploadPhoto.mutateAsync({ entryId, entryDate: date, userId: user.id, ...prepared })
      } catch (err) {
        console.error('[PhotoPaste] FAILED:', err)
        setPhotoError(err instanceof Error ? err.message : 'Paste failed')
      } finally {
        pastingRef.current = false
        setPastingPhoto(false)
      }
    },
    [user, date, ensureEntry, uploadPhoto]
  )

  // Paste an image from the clipboard (e.g. copied from Google Photos) straight
  // into the entry's photos. Capture phase so it runs before the rich-text
  // editor; only acts when the clipboard actually holds an image.
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const file = getImageFromClipboard(e)
      if (!file) return
      e.preventDefault()
      void pasteImage(file)
    }
    document.addEventListener('paste', handlePaste, true)
    return () => document.removeEventListener('paste', handlePaste, true)
  }, [pasteImage])

  const handleDeletePhoto = async (photoId: string, storagePath: string, printPath?: string | null, thumbPath?: string | null) => {
    if (!date) return
    try {
      await deletePhoto.mutateAsync({ photoId, storagePath, printPath, thumbPath, entryDate: date })
    } catch (err) {
      console.error('Failed to delete photo:', err)
    }
  }

  const handleAddItem = async (data: {
    categoryId: string
    name: string
    rating: number | null
    locationName: string | null
    ingredients?: string | null
    instructions?: string | null
    recipeTagIds?: string[]
  }) => {
    if (!user || !date) return
    try {
      const entryId = await ensureEntry()
      await addTaggedItem.mutateAsync({
        entryId,
        entryDate: date,
        categoryId: data.categoryId,
        userId: user.id,
        name: data.name,
        rating: data.rating,
        locationName: data.locationName,
        ingredients: data.ingredients,
        instructions: data.instructions,
        recipeTagIds: data.recipeTagIds,
      })
    } catch (err) {
      console.error('Failed to add item:', err)
    }
  }

  const handleDeleteItem = async (itemId: string) => {
    if (!date) return
    try {
      await deleteTaggedItem.mutateAsync({ itemId, entryDate: date })
    } catch (err) {
      console.error('Failed to delete item:', err)
    }
  }

  const goToEntry = useCallback(
    (target: string | null) => {
      if (!target) return
      navigate(`/journal/${target}`)
    },
    [navigate]
  )

  // ─── Swipe navigation (mobile) ───
  // Track the touch start point and decide on touchend whether it was a
  // deliberate horizontal swipe. Swipes are ignored while editing (text
  // selection / caret drags) and while any overlay is open.
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const swipeBlocked =
    isEditing || lightboxIndex !== null || showAddItem || showMoveSheet || showTripSheet || showMilestoneSheet
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) { touchStartRef.current = null; return }
    const t = e.touches[0]
    touchStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() }
  }
  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start || swipeBlocked) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    const elapsed = Date.now() - start.t
    // Must be mostly horizontal, far enough, and quick enough to be a swipe.
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || elapsed > 800) return
    if (dx < 0) goToEntry(nextDate)   // swipe left -> newer entry
    else goToEntry(prevDate)          // swipe right -> older entry
  }

  const handleDateChange = (newDate: string) => {
    setShowDatePicker(false)
    if (newDate && newDate !== date) {
      // Reset local state for new date
      setLocalContent('')
      setIsEditing(false)
      entryIdRef.current = null
      navigate(`/journal/${newDate}`, { replace: true })
    }
  }

  const handleMoveEntry = async () => {
    if (!entry || !date || !moveTarget || moveTarget === date || moveTargetTaken) return
    setMoveError(null)
    try {
      await updateEntryDate.mutateAsync({ entryId: entry.id, newDate: moveTarget, oldDate: date })
      const target = moveTarget
      setShowMoveSheet(false)
      setMoveTarget('')
      navigate(`/journal/${target}`, { replace: true })
    } catch (err) {
      // Unique constraint race: an entry appeared on the target date after our check.
      console.error('Failed to change entry date:', err)
      setMoveError('Could not change the date — an entry may already exist on that date.')
    }
  }

  const handleFamilyToggle = async () => {
    if (familyShareOpen && familyPost) {
      // Turning off — show confirmation
      setShowRemoveConfirm(true)
    } else if (!familyShareOpen) {
      // Turning on — initialize caption from user's section text
      setFamilyShareOpen(true)
      const mySection = entry?.sections?.find((s: EntrySection) => s.user_id === user?.id)
      const plainText = mySection?.content
        ? mySection.content.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
        : ''
      setFamilyCaption(plainText)
      // Select all photos by default
      setFamilySelectedPhotos(new Set((entry?.photos ?? []).map(p => p.id)))
      setFamilyExcludedMedia(new Set())
    }
  }

  const handleFamilyRemove = async () => {
    if (!familyPost) return
    await deleteFamilyPost.mutateAsync(familyPost.id)
    setFamilyShareOpen(false)
    setFamilyCaption('')
    setFamilySelectedPhotos(new Set())
    setShowRemoveConfirm(false)
  }

  const handleFamilySave = async () => {
    if (!entry || !user) return
    setFamilySaving(true)
    try {
      const photoIds = Array.from(familySelectedPhotos)
      // Media visibility lives on each journal_media row; only touch the ones that changed.
      await Promise.all(
        (entry.media ?? [])
          .filter(m => m.share_to_family === familyExcludedMedia.has(m.id))
          .map(m => updateMedia.mutateAsync({
            mediaId: m.id,
            entryDate: date!,
            changes: { share_to_family: !familyExcludedMedia.has(m.id) },
          }))
      )
      if (familyPost) {
        await updateFamilyPost.mutateAsync({
          postId: familyPost.id,
          caption: familyCaption.trim() || null,
          photoIds,
        })
      } else {
        await createFamilyPost.mutateAsync({
          entryId: entry.id,
          caption: familyCaption.trim() || null,
          userId: user.id,
          photoIds,
          entryDate: date!,
        })
      }
    } catch (err) {
      console.error('Failed to save family post:', err)
    }
    setFamilySaving(false)
  }

  const toggleFamilyMedia = (mediaId: string) => {
    setFamilyExcludedMedia(prev => {
      const next = new Set(prev)
      if (next.has(mediaId)) next.delete(mediaId)
      else next.add(mediaId)
      return next
    })
  }

  const toggleFamilyPhoto = (photoId: string) => {
    setFamilySelectedPhotos(prev => {
      const next = new Set(prev)
      if (next.has(photoId)) {
        next.delete(photoId)
      } else {
        next.add(photoId)
      }
      return next
    })
  }

  if (!date) return null

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 rounded animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
        <div className="h-32 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
        <div className="h-32 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
      </div>
    )
  }

  const sections = entry?.sections ?? []
  const photos = entry?.photos ?? []
  const media = sortMedia(entry?.media)
  // Lightbox sequence follows page order: video clips (shown above photos),
  // then photos.
  const lightboxVideos = media.filter((m) => m.file_type === 'video')
  const lightboxItems: LightboxItem[] = [
    ...lightboxVideos.map((m): LightboxItem => ({
      type: 'video',
      src: m.file_url || getMediaUrl(m.file_path),
      poster: m.thumbnail_path ? getMediaUrl(m.thumbnail_path) : null,
    })),
    ...[...photos]
      .sort((a, b) => a.display_order - b.display_order)
      .map((p): LightboxItem => ({ type: 'image', src: getStorageUrl(p.storage_path) })),
  ]
  const taggedItems = entry?.tagged_items ?? []
  const mySection = sections.find((s) => s.user_id === user?.id)
  const otherSections = sections.filter((s) => s.user_id !== user?.id)

  const navBtnStyle = (enabled: boolean): React.CSSProperties => ({
    color: enabled ? 'var(--text-secondary)' : 'var(--text-muted)',
    opacity: adjacentLoading ? 0.5 : enabled ? 1 : 0.3,
    cursor: enabled ? 'pointer' : 'default',
  })

  return (
    <div className="pb-24" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
      {/* Header */}
      <div className="flex items-center gap-3 mb-2">
        <button
          onClick={() => navigate('/journal')}
          className="w-10 h-10 flex items-center justify-center rounded-lg cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1
          className={entry ? 'text-xl flex-1 cursor-pointer' : 'text-xl flex-1'}
          style={{ fontFamily: "'Playfair Display', serif", fontWeight: 700, color: 'var(--text-primary)' }}
          onClick={() => { if (entry) { setMoveTarget(date); setMoveError(null); setShowMoveSheet(true) } }}
          title={entry ? 'Change entry date' : undefined}
        >
          {formatDateHeading(date)}
          {entry && (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block ml-2" style={{ opacity: 0.35, verticalAlign: 'baseline' }}>
              <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
            </svg>
          )}
        </h1>
        {/* Previous / next entry navigation. Always rendered so the buttons
            keep a fixed position; disabled when no adjacent entry exists. */}
        <div
          className={`flex items-center flex-shrink-0 ${adjacentLoading ? 'animate-pulse' : ''}`}
          aria-busy={adjacentLoading}
        >
          <button
            onClick={() => goToEntry(prevDate)}
            disabled={!prevDate || adjacentLoading}
            aria-label={prevDate ? `Previous entry, ${formatDateHeading(prevDate)}` : 'No earlier entry'}
            title={prevDate ? formatDateHeading(prevDate) : 'No earlier entry'}
            className="w-9 h-9 flex items-center justify-center rounded-lg transition-opacity"
            style={navBtnStyle(!!prevDate && !adjacentLoading)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <button
            onClick={() => goToEntry(nextDate)}
            disabled={!nextDate || adjacentLoading}
            aria-label={nextDate ? `Next entry, ${formatDateHeading(nextDate)}` : 'No later entry'}
            title={nextDate ? formatDateHeading(nextDate) : 'No later entry'}
            className="w-9 h-9 flex items-center justify-center rounded-lg transition-opacity"
            style={navBtnStyle(!!nextDate && !adjacentLoading)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </div>
        {!isEditing && (
          <button
            onClick={() => setIsEditing(true)}
            className="px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'white' }}
          >
            Edit
          </button>
        )}
      </div>

      {/* Date picker */}
      <div className="mb-6 ml-13">
        <button
          onClick={() => setShowDatePicker(!showDatePicker)}
          className="flex items-center gap-1.5 text-xs font-medium cursor-pointer px-2 py-1 rounded-md transition-colors duration-150"
          style={showDatePicker ? { color: 'white', backgroundColor: 'var(--accent)' } : { color: 'var(--accent)' }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          Change date
        </button>
        {showDatePicker && (
          <div className="mt-2">
            <input
              type="date"
              defaultValue={date}
              max={today}
              onChange={(e) => handleDateChange(e.target.value)}
              className="rounded-lg border p-2.5 text-sm"
              style={{
                backgroundColor: 'var(--input-bg)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        )}
      </div>

      {/* Sections */}
      <div className="space-y-4 mb-6">
        {/* Other user's sections (read-only) */}
        {otherSections.map((section) => {
          const isChris = (section as EntrySection & { user?: { name: string } }).user?.name?.toLowerCase() === 'chris'
          const borderColor = isChris ? 'var(--chris-color)' : 'var(--krista-color)'
          const authorName = (section as EntrySection & { user?: { name: string } }).user?.name ?? 'Unknown'

          return (
            <div key={section.id}>
              <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>
                {authorName}'s Entry
              </div>
              <div
                className="rounded-xl border p-4"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-card)',
                  borderLeftWidth: '3px',
                  borderLeftColor: borderColor,
                }}
              >
                <div
                  className="text-sm leading-relaxed"
                  style={{ color: 'var(--text-primary)' }}
                  dangerouslySetInnerHTML={{ __html: section.content ?? '' }}
                />
              </div>
            </div>
          )
        })}

        {/* Current user's section */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Your Entry
            </span>
            {saveStatus !== 'idle' && (
              <span className="text-xs" style={{ color: saveStatus === 'saved' ? 'var(--accent)' : 'var(--text-muted)' }}>
                {saveStatus === 'saving' ? 'Saving...' : 'Saved ✓'}
              </span>
            )}
          </div>

          {isEditing ? (
            <div>
              <div
                className="rounded-xl border overflow-hidden"
                style={{
                  borderLeftWidth: '3px',
                  borderLeftColor: user?.name?.toLowerCase() === 'chris' ? 'var(--chris-color)' : 'var(--krista-color)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <div className="p-4" style={{ backgroundColor: 'var(--bg-card)' }}>
                  <RichTextEditor
                    content={localContent}
                    onChange={handleContentChange}
                    placeholder="What happened today?"
                  />
                </div>
              </div>
              <button
                onClick={() => setIsEditing(false)}
                className="mt-2 text-sm font-medium cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                Done editing
              </button>
            </div>
          ) : (
            <div
              className="rounded-xl border p-4 cursor-pointer"
              onClick={() => setIsEditing(true)}
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-card)',
                borderLeftWidth: '3px',
                borderLeftColor: user?.name?.toLowerCase() === 'chris' ? 'var(--chris-color)' : 'var(--krista-color)',
              }}
            >
              {mySection?.content ? (
                <div
                  className="text-sm leading-relaxed"
                  style={{ color: 'var(--text-primary)' }}
                  dangerouslySetInnerHTML={{ __html: mySection.content }}
                />
              ) : (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  Tap to write your entry...
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Audio & video (below the text, above photos) */}
      <MediaAttachments
        entryDate={date}
        media={media}
        userId={user?.id}
        ensureEntry={ensureEntry}
      />

      {/* Photos */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Photos
          </span>
          <div className="flex items-center gap-2">
            {photos.length > 0 && (
              <button
                onClick={() => setEditingPhotos(!editingPhotos)}
                className="w-7 h-7 flex items-center justify-center rounded-lg cursor-pointer"
                style={{
                  backgroundColor: editingPhotos ? 'var(--accent)' : 'var(--bg-card)',
                  color: editingPhotos ? 'white' : 'var(--text-muted)',
                  border: editingPhotos ? 'none' : '1px solid var(--border-card)',
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                </svg>
              </button>
            )}
            <label
              className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'white' }}
            >
              {uploadingPhoto ? 'Uploading...' : 'Add Photos'}
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handlePhotoUpload}
                className="hidden"
                disabled={uploadingPhoto}
              />
            </label>
          </div>
        </div>

        {photoError && (
          <div className="mb-2 px-3 py-2 rounded-lg text-xs font-medium" style={{ backgroundColor: '#FEE2E2', color: '#991B1B' }}>
            Photo upload error: {photoError}
          </div>
        )}

        {photos.length > 0 ? (
          <div className="flex gap-2 overflow-x-auto photo-scroll pb-2">
            {photos
              .sort((a, b) => a.display_order - b.display_order)
              .map((photo, photoIndex) => (
                <div key={photo.id} className="relative flex-shrink-0">
                  <img
                    src={getStorageUrl(photo.storage_path)}
                    alt=""
                    className="w-24 h-24 object-cover rounded-lg cursor-pointer"
                    onClick={() => {
                      if (!editingPhotos) setLightboxIndex(lightboxVideos.length + photoIndex)
                    }}
                    style={editingPhotos ? { opacity: 0.7 } : undefined}
                    loading="lazy"
                  />
                  {editingPhotos && (
                    <button
                      onClick={() => handleDeletePhoto(photo.id, photo.storage_path, photo.print_path, photo.thumb_path)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center text-xs text-white cursor-pointer"
                      style={{ backgroundColor: '#E5534B' }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
          </div>
        ) : (
          <p className="text-sm py-4 text-center" style={{ color: 'var(--text-muted)' }}>
            No photos yet
          </p>
        )}
      </div>

      {/* Tagged Items */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Tagged Items
          </span>
          <button
            onClick={() => setShowAddItem(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'white' }}
          >
            Add Item
          </button>
        </div>

        {taggedItems.length > 0 ? (
          <div className="space-y-2">
            {taggedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 rounded-xl border p-3"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <span className="text-lg">{item.category?.emoji}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                    {item.name}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {item.category?.name}
                    {item.location_name && ` · ${item.location_name}`}
                  </div>
                </div>
                {item.rating && (
                  <div className="flex gap-0.5 text-sm">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <span key={star} style={{ color: star <= item.rating! ? '#F59E0B' : 'var(--border-card)' }}>
                        ★
                      </span>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => handleDeleteItem(item.id)}
                  className="w-6 h-6 flex items-center justify-center rounded-full text-xs cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm py-4 text-center" style={{ color: 'var(--text-muted)' }}>
            No items tagged yet
          </p>
        )}
      </div>

      {/* Trip */}
      <div className="mt-6">
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          Trip
        </span>
        {entry?.trip_entries?.[0]?.trip ? (
          <div className="mt-2">
            <div
              className="flex items-center gap-3 rounded-xl border-2 p-3"
              style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--bg-card)' }}
            >
              <span className="text-lg">✈️</span>
              <button
                onClick={() => navigate(`/trips/${entry.trip_entries![0].trip!.id}`)}
                className="flex-1 text-left cursor-pointer"
              >
                <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {entry.trip_entries[0].trip!.title}
                </div>
              </button>
              <button
                onClick={async () => {
                  const te = entry.trip_entries![0]
                  await removeEntryFromTrip.mutateAsync({
                    tripId: te.trip_id,
                    entryId: entry.id,
                    entryDate: date,
                  })
                }}
                className="text-xs font-medium cursor-pointer px-2 py-1 rounded-lg"
                style={{ color: '#991B1B', backgroundColor: '#FEE2E2' }}
              >
                Remove
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2">
            <button
              onClick={() => setShowTripSheet(true)}
              className="w-full py-2.5 rounded-xl text-sm font-medium border-2 border-dashed cursor-pointer"
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            >
              + Add to Trip
            </button>
          </div>
        )}
      </div>

      {/* Baby Milestone */}
      <div className="mt-6">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Baby Milestone
          </span>
          <button
            onClick={() => setShowMilestoneSheet(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={{ backgroundColor: '#FFF8E7', color: '#D4A853', border: '1px solid #F0C987' }}
          >
            + Add Milestone
          </button>
        </div>
        {babyMilestones.filter(m => m.entry_id === entry?.id).map((m) => (
          <div
            key={m.id}
            className="rounded-xl border-2 p-3 flex items-center gap-2 mb-2"
            style={{ borderColor: '#F0C987', backgroundColor: '#FFF8E7' }}
          >
            <span className="text-lg">🌟</span>
            <div className="flex-1">
              <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{m.title}</span>
            </div>
            <button
              onClick={async () => {
                if (confirm(`Mark "${m.title}" as incomplete?`)) {
                  // Deleting the row drops the date, notes, photo, and the
                  // entry link in one go. baby_milestones.entry_id has
                  // ON DELETE SET NULL, but we're deleting the milestone
                  // row itself — the journal entry stays untouched. The
                  // preset (if any) will re-appear as unchecked in the
                  // Baby milestones view on next render.
                  await deleteBabyMilestone.mutateAsync(m.id)
                }
              }}
              disabled={deleteBabyMilestone.isPending}
              className="text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ color: 'var(--text-secondary)' }}
              title="Mark as incomplete and unlink from this entry"
            >
              ↩ Mark as incomplete
            </button>
          </div>
        ))}
      </div>

      {/* Share to Family */}
      {entry && (
        <div className="mt-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Family Feed
            </span>
            <button
              onClick={handleFamilyToggle}
              className="w-10 h-6 rounded-full relative cursor-pointer transition-colors duration-200"
              style={{ backgroundColor: familyShareOpen ? '#6B5CA5' : 'var(--border-card)' }}
            >
              <div
                className="w-4 h-4 rounded-full bg-white absolute top-1 transition-all duration-200"
                style={{ left: familyShareOpen ? '22px' : '2px' }}
              />
            </button>
          </div>

          {familyShareOpen && (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: '#FFF8E7', borderColor: '#F0E6C8' }}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm">👨\u200D👩\u200D👧</span>
                <span className="text-xs font-medium" style={{ color: '#B8860B' }}>
                  {familyPost ? 'Shared to family feed' : 'Share this entry with family'}
                </span>
              </div>

              {/* Caption */}
              <div>
                <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                  Caption
                </label>
                <textarea
                  value={familyCaption}
                  onChange={(e) => setFamilyCaption(e.target.value)}
                  placeholder="Write a caption for family..."
                  rows={3}
                  className="w-full rounded-lg border p-2.5 text-sm resize-none"
                  style={{
                    backgroundColor: 'white',
                    borderColor: '#E8E4DE',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {/* Photo selector */}
              {photos.length > 0 && (
                <div>
                  <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                    Photos to share
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {photos
                      .sort((a, b) => a.display_order - b.display_order)
                      .map((photo) => {
                        const selected = familySelectedPhotos.has(photo.id)
                        return (
                          <button
                            key={photo.id}
                            onClick={() => toggleFamilyPhoto(photo.id)}
                            className="relative w-16 h-16 rounded-lg overflow-hidden cursor-pointer"
                            style={{
                              opacity: selected ? 1 : 0.4,
                              outline: selected ? '2px solid #6B5CA5' : 'none',
                              outlineOffset: 1,
                            }}
                          >
                            <img
                              src={getStorageUrl(photo.storage_path)}
                              alt=""
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                            <div
                              className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center text-xs"
                              style={{
                                backgroundColor: selected ? '#6B5CA5' : 'rgba(255,255,255,0.7)',
                                color: selected ? 'white' : 'transparent',
                              }}
                            >
                              {selected ? '✓' : ''}
                            </div>
                          </button>
                        )
                      })}
                  </div>
                  {familySelectedPhotos.size === 0 && (
                    <p className="text-xs mt-1" style={{ color: '#B8860B' }}>
                      No photos selected (text-only post)
                    </p>
                  )}
                </div>
              )}

              {/* Media selector */}
              {media.length > 0 && (
                <div>
                  <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                    Audio &amp; video to share
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {media.map((m) => {
                      const selected = !familyExcludedMedia.has(m.id)
                      return (
                        <button
                          key={m.id}
                          onClick={() => toggleFamilyMedia(m.id)}
                          className="relative w-16 h-16 rounded-lg overflow-hidden cursor-pointer flex items-center justify-center"
                          style={{
                            opacity: selected ? 1 : 0.4,
                            outline: selected ? '2px solid #6B5CA5' : 'none',
                            outlineOffset: 1,
                            backgroundColor: m.file_type === 'video' ? '#1a1a1a' : 'white',
                            color: m.file_type === 'video' ? 'white' : '#6B5CA5',
                          }}
                          title={m.caption ?? undefined}
                        >
                          {m.file_type === 'video' && m.thumbnail_path && (
                            <img src={getMediaUrl(m.thumbnail_path)} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
                          )}
                          <span className="relative text-[10px] font-semibold px-1 rounded" style={m.file_type === 'video' ? { backgroundColor: 'rgba(0,0,0,0.55)' } : undefined}>
                            {m.file_type === 'video' ? '▶' : '♪'} {formatDuration(m.duration_seconds)}
                          </span>
                          <div
                            className="absolute top-1 right-1 w-5 h-5 rounded-full flex items-center justify-center text-xs"
                            style={{
                              backgroundColor: selected ? '#6B5CA5' : 'rgba(255,255,255,0.7)',
                              color: selected ? 'white' : 'transparent',
                            }}
                          >
                            {selected ? '✓' : ''}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Save button */}
              <button
                onClick={handleFamilySave}
                disabled={familySaving}
                className="w-full py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: '#6B5CA5' }}
              >
                {familySaving ? 'Saving...' : familyPost ? 'Update Family Post' : 'Share to Family'}
              </button>
            </div>
          )}

          {/* Remove confirmation */}
          {showRemoveConfirm && (
            <div
              className="rounded-xl border p-4 mt-2"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
            >
              <p className="text-sm mb-3" style={{ color: 'var(--text-primary)' }}>
                Remove from family feed?
              </p>
              <div className="flex gap-2 justify-end">
                <button
                  onClick={() => setShowRemoveConfirm(false)}
                  className="px-3 py-1.5 rounded-lg text-sm cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
                <button
                  onClick={handleFamilyRemove}
                  className="px-3 py-1.5 rounded-lg text-sm font-medium text-white cursor-pointer"
                  style={{ backgroundColor: '#E5534B' }}
                >
                  Remove
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Milestone picker sheet */}
      {/* Change entry date */}
      <BottomSheet
        isOpen={showMoveSheet}
        onClose={() => { setShowMoveSheet(false); setMoveTarget(''); setMoveError(null) }}
        title="Change Entry Date"
      >
        <div className="space-y-3">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Move this entry — with both sections, photos, and tagged items — to a different date.
          </p>
          <input
            type="date"
            value={moveTarget}
            max={today}
            onChange={(e) => { setMoveTarget(e.target.value); setMoveError(null) }}
            className="w-full rounded-lg border p-2.5 text-sm"
            style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
          />
          {moveTargetTaken && (
            <div className="px-3 py-2 rounded-lg text-xs font-medium" style={{ backgroundColor: '#FEE2E2', color: '#991B1B' }}>
              An entry already exists on {formatDateHeading(moveTarget)}. Changing the date will not merge them — choose a different date or edit the other entry instead.
            </div>
          )}
          {(entry?.trip_entries?.length ?? 0) > 0 && (
            <div className="px-3 py-2 rounded-lg text-xs font-medium" style={{ backgroundColor: '#FEF3C7', color: '#92400E' }}>
              This entry is part of a trip. Changing the date may remove it from the trip's date range.
            </div>
          )}
          {moveError && (
            <div className="px-3 py-2 rounded-lg text-xs font-medium" style={{ backgroundColor: '#FEE2E2', color: '#991B1B' }}>
              {moveError}
            </div>
          )}
          <button
            onClick={handleMoveEntry}
            disabled={!moveTarget || moveTarget === date || moveTargetTaken || updateEntryDate.isPending}
            className="w-full py-3 rounded-xl text-sm font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'white',
              opacity: !moveTarget || moveTarget === date || moveTargetTaken || updateEntryDate.isPending ? 0.5 : 1,
            }}
          >
            {updateEntryDate.isPending ? 'Moving...' : 'Change Date'}
          </button>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={showMilestoneSheet}
        onClose={() => { setShowMilestoneSheet(false); setCustomMilestoneTitle('') }}
        title="Add Baby Milestone"
      >
        {(() => {
          const completedTitles = new Set(babyMilestones.map(m => m.title))
          const uncompleted = [...PREGNANCY_MILESTONES, ...FIRST_YEAR_MILESTONES].filter(t => !completedTitles.has(t))

          const handleAdd = async (title: string, type: string) => {
            if (!entry || !date) return
            await createBabyMilestone.mutateAsync({
              title,
              milestone_type: type,
              milestone_date: date,
              entry_id: entry.id,
            })
            setShowMilestoneSheet(false)
            setCustomMilestoneTitle('')
          }

          return (
            <div className="space-y-2">
              {uncompleted.length > 0 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
                    Preset Milestones
                  </div>
                  {uncompleted.map((title) => {
                    const type = PREGNANCY_MILESTONES.includes(title) ? 'pregnancy' : 'first_year'
                    return (
                      <button
                        key={title}
                        onClick={() => handleAdd(title, type)}
                        disabled={createBabyMilestone.isPending}
                        className="w-full text-left rounded-xl border p-3 flex items-center gap-3 cursor-pointer disabled:opacity-50"
                        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
                      >
                        <span className="text-lg">🌟</span>
                        <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
                      </button>
                    )
                  })}
                  <hr className="my-2" style={{ borderColor: 'var(--border-card)' }} />
                </>
              )}
              <div className="text-xs font-semibold uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
                Custom Milestone
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customMilestoneTitle}
                  onChange={(e) => setCustomMilestoneTitle(e.target.value)}
                  placeholder="e.g. First time at the park"
                  className="flex-1 rounded-lg border p-2.5 text-sm"
                  style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
                />
                <button
                  onClick={() => handleAdd(customMilestoneTitle.trim(), 'custom')}
                  disabled={!customMilestoneTitle.trim() || createBabyMilestone.isPending}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Add
                </button>
              </div>
            </div>
          )
        })()}
      </BottomSheet>

      {/* Trip picker sheet */}
      <BottomSheet
        isOpen={showTripSheet}
        onClose={() => setShowTripSheet(false)}
        title="Add to Trip"
      >
        {(() => {
          // Split trips into overlapping (entry date within trip range) and others
          const overlapping = allTrips.filter(
            t => date! >= t.start_date && date! <= t.end_date
          )
          const others = allTrips.filter(
            t => !(date! >= t.start_date && date! <= t.end_date)
          )

          return (
            <div className="space-y-2">
              {overlapping.length > 0 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    Matching Date Range
                  </div>
                  {overlapping.map(trip => (
                    <button
                      key={trip.id}
                      onClick={async () => {
                        if (!entry) return
                        await addEntryToTrip.mutateAsync({
                          tripId: trip.id,
                          entryId: entry.id,
                          entryDate: date,
                        })
                        setShowTripSheet(false)
                      }}
                      className="w-full text-left rounded-xl border p-3 flex items-center gap-3 cursor-pointer"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
                    >
                      <span className="text-lg">✈️</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{trip.title}</div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {trip.start_date} — {trip.end_date}
                        </div>
                      </div>
                    </button>
                  ))}
                </>
              )}
              {overlapping.length > 0 && others.length > 0 && (
                <hr style={{ borderColor: 'var(--border-card)' }} />
              )}
              {others.length > 0 && (
                <>
                  <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    All Trips
                  </div>
                  {others.map(trip => (
                    <button
                      key={trip.id}
                      onClick={async () => {
                        if (!entry) return
                        await addEntryToTrip.mutateAsync({
                          tripId: trip.id,
                          entryId: entry.id,
                          entryDate: date,
                        })
                        setShowTripSheet(false)
                      }}
                      className="w-full text-left rounded-xl border p-3 flex items-center gap-3 cursor-pointer"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
                    >
                      <span className="text-lg">✈️</span>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{trip.title}</div>
                        <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {trip.start_date} — {trip.end_date}
                        </div>
                      </div>
                    </button>
                  ))}
                </>
              )}
              {allTrips.length === 0 && (
                <p className="text-sm text-center py-4" style={{ color: 'var(--text-muted)' }}>
                  No trips yet.
                </p>
              )}
              <button
                onClick={() => {
                  setShowTripSheet(false)
                  navigate('/trips/new')
                }}
                className="w-full py-2.5 rounded-xl text-sm font-medium border-2 border-dashed cursor-pointer mt-2"
                style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
              >
                + Create New Trip
              </button>
            </div>
          )
        })()}
      </BottomSheet>

      {/* Add Item Sheet */}
      <AddItemSheet
        isOpen={showAddItem}
        onClose={() => setShowAddItem(false)}
        onAdd={handleAddItem}
      />

      {/* Photo Lightbox */}
      {lightboxIndex !== null && (
        <Lightbox
          items={lightboxItems}
          startIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}

      {/* Pasting photo indicator */}
      {pastingPhoto && (
        <div
          className="fixed left-1/2 -translate-x-1/2 flex items-center gap-2 px-4 py-2.5 rounded-lg shadow-lg z-50"
          style={{ bottom: 88, backgroundColor: 'var(--text-primary)', color: 'var(--bg-card)' }}
        >
          <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <span className="text-sm font-medium">Pasting photo…</span>
        </div>
      )}
    </div>
  )
}
