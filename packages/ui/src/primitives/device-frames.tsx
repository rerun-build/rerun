'use client'

import type { ReactNode } from 'react'

// Real proportions of the hardware, drawn in the panel's dark: a 16:10 laptop and a 390 × 844 phone.
// The screen of each is laid out at the size the app is made for, then scaled to fill it exactly.

const LAPTOP = { screenWidth: 720, appWidth: 1200 }
const LAPTOP_SCREEN_HEIGHT = LAPTOP.screenWidth / 1.6
const LAPTOP_SCALE = LAPTOP.screenWidth / LAPTOP.appWidth

const PHONE = { screenWidth: 214, appWidth: 390, appHeight: 844 }
const PHONE_SCALE = PHONE.screenWidth / PHONE.appWidth

export function LaptopFrame({ children }: { children: ReactNode }) {
    return (
        <div className="flex flex-col items-center">
            <div className="relative rounded-t-[20px] bg-[#0b0b0d] px-3.5 pt-3.5 pb-5 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14),0_40px_80px_-30px_rgb(0_0_0/0.9)]">
                <span aria-hidden className="absolute top-1.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-[#1f1f23] ring-1 ring-white/10" />
                <div className="overflow-hidden rounded-[4px] bg-background" style={{ width: LAPTOP.screenWidth, height: LAPTOP_SCREEN_HEIGHT }}>
                    <div className="origin-top-left rtl:origin-top-right" style={{ width: LAPTOP.appWidth, height: LAPTOP_SCREEN_HEIGHT / LAPTOP_SCALE, transform: `scale(${LAPTOP_SCALE})` }}>
                        {children}
                    </div>
                </div>
            </div>
            <div className="relative h-3.5 w-[calc(100%+7rem)] rounded-b-[18px] bg-[#232327] shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_30px_50px_-20px_rgb(0_0_0/0.9)]">
                <span aria-hidden className="absolute top-0 left-1/2 h-1.5 w-28 -translate-x-1/2 rounded-b-lg bg-[#141416]" />
            </div>
        </div>
    )
}

export function PhoneFrame({ children }: { children: ReactNode }) {
    return (
        <div className="rounded-[2.6rem] bg-[#0b0b0d] p-[9px] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.16),inset_0_0_0_3px_#050506,0_40px_80px_-30px_rgb(0_0_0/0.95)]">
            <div className="relative overflow-hidden rounded-[2.05rem] bg-background" style={{ width: PHONE.screenWidth, height: PHONE.appHeight * PHONE_SCALE }}>
                <span aria-hidden className="absolute top-2 left-1/2 z-10 h-[18px] w-16 -translate-x-1/2 rounded-full bg-black" />
                <div className="origin-top-left rtl:origin-top-right" style={{ width: PHONE.appWidth, height: PHONE.appHeight, transform: `scale(${PHONE_SCALE})` }}>
                    {children}
                </div>
            </div>
        </div>
    )
}
