-- Quiet start for the arcade cabinet: hides MAME's pop-up messages for the
-- first few seconds of a game. With -autosave MAME always tries to carry on
-- from a saved place, so a game with none says "Error: Load state file auto
-- not found", and one with a place says "Loaded state auto". The front end
-- has already asked the player (new game or continue), so neither helps.
local exports = {
	name = 'quietstart',
	version = '1.0',
	description = "Hides MAME's pop-up messages as a game starts",
	license = 'BSD-3-Clause',
	author = { name = 'astrog21/arcade' } }

local quietstart = exports
local frame_sub, reset_sub

local SECONDS = 4

function quietstart.startplugin()
	local quiet_until

	-- Emulated time, so a slow start or a pause doesn't cut it short.
	local function now() return manager.machine.time:as_double() end

	reset_sub = emu.add_machine_reset_notifier(function ()
		quiet_until = now() + SECONDS
	end)

	frame_sub = emu.add_machine_frame_notifier(function ()
		if not quiet_until then return end
		if now() > quiet_until then quiet_until = nil; return end
		manager.machine:popmessage()
	end)
end

return exports
