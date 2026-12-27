/** Who may use the video editor: nobody, admins and the test accounts, or everyone. */
export const VIDEO_ACCESS = ['off', 'test', 'all'] as const
export type VideoAccess = (typeof VIDEO_ACCESS)[number]

/** Anything unknown, or a database without the column, keeps the editor to admins and the test accounts. */
export const readVideoAccess = (value: unknown): VideoAccess => VIDEO_ACCESS.find((access) => access === value) ?? 'test'
