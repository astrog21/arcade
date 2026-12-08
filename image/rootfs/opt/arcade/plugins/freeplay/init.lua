-- Free play for the arcade cabinet: a press of Player N Start drops a coin in
-- for that player, waits a few frames for the game to count it, then presses
-- Start for the game. Party guests never need the Coin buttons.
local exports = {
	name = 'freeplay',
	version = '1.0',
	description = 'Free play: pressing Start puts a coin in first',
	license = 'BSD-3-Clause',
	author = { name = 'astrog21/arcade' } }

local freeplay = exports
local frame_sub, reset_sub, stop_sub

-- Frames (at the game's own rate) for each step of one press.
local COIN_ON, COIN_OFF, START_ON, START_OFF = 0, 4, 12, 18

function freeplay.startplugin()
	local players = {}

	local function find(tokens)
		local ioport = manager.machine.ioport
		for _, token in ipairs(tokens) do
			local t = ioport:token_to_input_type(token)
			for _, port in pairs(ioport.ports) do
				for _, field in pairs(port.fields) do
					if field.type == t then return field end
				end
			end
		end
	end

	local function setup()
		players = {}
		for n = 1, 2 do
			local start = find({ 'START' .. n })
			local coin = find({ 'COIN' .. n, 'COIN1' })
			if start and coin then
				players[#players + 1] = { start = start, coin = coin, seq = start:input_seq('standard'), held = false, step = nil }
			end
		end
	end

	reset_sub = emu.add_machine_reset_notifier(setup)

	frame_sub = emu.add_machine_frame_notifier(function ()
		if manager.machine.paused then return end
		local input = manager.machine.input
		for _, p in ipairs(players) do
			local down = input:seq_pressed(p.seq)
			if down and not p.held and p.step == nil then p.step = 0 end
			p.held = down
			if p.step ~= nil then
				local s = p.step
				if s == COIN_ON then p.coin:set_value(1)
				elseif s == COIN_OFF then p.coin:clear_value()
				elseif s == START_ON then p.start:set_value(1)
				elseif s == START_OFF then p.start:clear_value(); p.step = nil; goto continue end
				p.step = s + 1
			end
			::continue::
		end
	end)

	stop_sub = emu.add_machine_stop_notifier(function ()
		for _, p in ipairs(players) do p.coin:clear_value(); p.start:clear_value() end
		players = {}
	end)
end

return exports
