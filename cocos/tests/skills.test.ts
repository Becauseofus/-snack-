import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SnakeWorld, type Cell } from '../assets/scripts/logic/SnakeWorld';
import { CANDY_FLIP_SECONDS, intervalMs } from '../assets/scripts/logic/config';
import { paintField, snakePolylines } from '../assets/scripts/logic/paint';
import { FX } from '../assets/scripts/logic/fx';

function world(mode: 'classic' | 'zen' = 'classic') {
    const w = new SnakeWorld(20, 14, mode, undefined, false);
    w.berry = [0,0];
    return w;
}
test('skill dispatch, twenty-second cooldown, and new-round reset', () => {
    const w=world();
    assert.equal(w.castSkill('classic'), false);
    assert.equal(w.castSkill('dufaxing'),true);
    assert.equal(w.spits.length,1);
    assert.equal(w.castSkill('dufaxing'),false);
    w.tickSkills(19.9);
    assert.equal(w.castSkill('dufaxing'),false);
    w.tickSkills(0.11);
    assert.equal(w.castSkill('dufaxing'),true);
    w.reset();
    assert.equal(w.spits.length,0);
    assert.equal(w.castSkill('dufaxing'),true);
    w.alive=false;
    const x=w.spits[0].x, cooldown=w.skillCooldowns.dufaxing;
    w.tickSkills(10);
    assert.equal(w.spits[0].x,x);
    assert.equal(w.skillCooldowns.dufaxing,cooldown);
});

test('candy flip trades the old head and tail and preserves food, score, and pending growth', () => {
    const w = world();
    const body: Cell[] = [[19, 7], [18, 7], [17, 7], [17, 8], [16, 8]];
    w.snake = body.slice();
    w.pendingGrow = 1;
    w.score = 30;
    assert.equal(w.motion().fatal, true);
    assert.equal(w.castSkill('candy'), true);
    assert.equal(w.castSkill('candy'), false);
    w.tickSkills(CANDY_FLIP_SECONDS - 0.01);
    assert.deepEqual(w.step(), []);
    assert.deepEqual(w.snake, body);
    w.tickSkills(0.01);
    assert.deepEqual(w.snake, body.slice().reverse());
    assert.deepEqual(w.direction, [-1, 0]);
    assert.deepEqual(w.berry, [0, 0]);
    assert.equal(w.score, 30);
    assert.equal(w.pendingGrow, 1);
    assert.deepEqual(w.step(), []);
    assert.deepEqual(w.snake[0], [15, 8]);
    assert.equal(w.snake.length, body.length + 1);
    w.tickSkills(30 - CANDY_FLIP_SECONDS - 0.01);
    assert.equal(w.castSkill('candy'), false);
    w.tickSkills(0.01);
    assert.equal(w.castSkill('candy'), true);
    w.reset();
    assert.equal(w.candyFlipLeft, 0);
    assert.equal(w.castSkill('candy'), true);
});

test('candy flip accepts a buffered turn away from the wall at the old tail', () => {
    const w = world();
    w.snake = [[3, 7], [2, 7], [1, 7], [0, 7]];
    assert.equal(w.turn(0, -1), true);
    assert.equal(w.castSkill('candy'), true);
    assert.deepEqual(w.queue, []);
    assert.equal(w.turn(1, 0), false);
    assert.equal(w.turn(0, 1), true);
    assert.equal(w.turn(1, 0), true);
    w.tickSkills(CANDY_FLIP_SECONDS);
    assert.deepEqual(w.direction, [0, 1]);
    w.step();
    assert.deepEqual(w.snake[0], [0, 8]);
    assert.deepEqual(w.direction, [1, 0]);
});

test('candy flip finds the outward turn direction across a zen wrap seam', () => {
    const w = world('zen');
    w.snake = [[17, 7], [18, 7], [19, 7], [0, 7]];
    w.direction = [-1, 0];
    assert.equal(w.castSkill('candy'), true);
    w.tickSkills(CANDY_FLIP_SECONDS);
    assert.deepEqual(w.direction, [1, 0]);
    w.step();
    assert.deepEqual(w.snake[0], [1, 7]);
});

test('robot magnet pulls fruit within four cells and applies normal score and growth once', () => {
    const w = world();
    const [x, y] = w.snake[0];
    w.berry = [x, y - 4];
    w.special = { x: x + 4, y: y + 1, kind: 'star', ttl: 9 };
    assert.equal(w.castSkill('robot'), true);
    assert.deepEqual(w.tickSkills(0.01), []);
    assert.deepEqual(w.magnetPulls.map(pull => pull.kind), ['berry']);
    assert.deepEqual(w.magnetFruitPosition(w.magnetPulls[0], [x, y], 0), [x, y - 4]);
    assert.notEqual(w.magnetFruitPosition(w.magnetPulls[0], [x, y], 0.5)[0], x);
    assert.deepEqual(w.tickSkills(0.28).map(e => [e.kind, e.amount, e.magnet]), [['berry', 10, true]]);
    assert.equal(w.pendingGrow, 1);
    assert.deepEqual(w.tickSkills(0.28), []);
    w.step();
    w.berry = [0, 0];
    w.tickSkills(0.01);
    assert.ok(w.magnetPulls.some(pull => pull.kind === 'star'));
    assert.ok(w.tickSkills(0.28).some(e => e.kind === 'star' && e.amount === 30));
    assert.equal(w.pendingGrow, 2);
});

test('robot magnet expires at thirty seconds and then cools down for thirty seconds', () => {
    const w = world();
    assert.equal(w.castSkill('robot'), true);
    for (let frame = 0; frame < 1799; frame++) w.tickSkills(1 / 60);
    assert.ok(w.robotMagnetLeft > 0);
    assert.equal(w.castSkill('robot'), false);
    w.tickSkills(1 / 60);
    assert.equal(w.robotMagnetLeft, 0);
    assert.ok(Math.abs(w.skillCooldowns.robot! - 30) < 1e-9);
    w.tickSkills(29.99);
    assert.equal(w.castSkill('robot'), false);
    w.tickSkills(0.01);
    assert.equal(w.castSkill('robot'), true);
    w.reset();
    assert.equal(w.robotMagnetLeft, 0);
    assert.equal(w.castSkill('robot'), true);
});

test('robot magnet handles a wrap and releases fruit when the skin changes', () => {
    const w = world('zen');
    w.snake = [[19, 7], [18, 7], [17, 7]];
    w.berry = [0, 7];
    w.castSkill('robot');
    w.tickSkills(0.01);
    assert.equal(w.magnetPulls.length, 1);
    w.stopRobotMagnet();
    assert.deepEqual(w.berry, [0, 7]);
    assert.deepEqual(w.magnetPulls, []);
    assert.equal(w.skillCooldowns.robot, 30);
    w.tickSkills(30);
    assert.equal(w.castSkill('robot'), true);
    w.tickSkills(0.01);
    // Entering the berry's original grid cell while it is in flight still scores just once.
    assert.deepEqual(w.step().map(e => e.amount), [10]);
    w.berry = [10, 0];
    assert.deepEqual(w.tickSkills(0.3), []);
    assert.equal(w.score, 10);
});
test('dragon coil lasts seven seconds and preserves turns, growth and challenge speed', () => {
    const coiled = new SnakeWorld(40, 14, 'challenge', undefined, false);
    const control = new SnakeWorld(40, 14, 'challenge', undefined, false);
    assert.equal(coiled.castSkill('dragon'), true);
    const initialSpeed = intervalMs(5, 'challenge', 0, 0);
    for (let n = 0; n < 8; n++) {
        for (const w of [coiled, control]) {
            const [x, y] = w.snake[0];
            const [dx, dy] = w.direction;
            w.berry = [x + dx, y + dy];
            if (n === 3) assert.equal(w.turn(0, -1), true);
            w.step();
            w.tickSkills(0.25);
        }
        assert.deepEqual(coiled.snake[0], control.snake[0]);
        assert.equal(coiled.snake.length + coiled.pendingGrow, control.snake.length);
        assert.equal(coiled.score, control.score);
        assert.equal(intervalMs(5, coiled.mode, coiled.eaten, coiled.slowLeft),
            intervalMs(5, control.mode, control.eaten, control.slowLeft));
    }
    assert.deepEqual(coiled.direction, [0, -1]);
    assert.ok(intervalMs(5, coiled.mode, coiled.eaten, coiled.slowLeft) < initialSpeed);
    assert.equal(coiled.castSkill('dragon'), false);
    for (let frame = 0; frame < 299; frame++) coiled.tickSkills(1 / 60);
    assert.ok(coiled.dragonCoilLeft > 0);
    coiled.tickSkills(1 / 60);
    assert.equal(coiled.dragonCoilLeft, 0);
    assert.ok(Math.abs(coiled.skillCooldowns.dragon! - 23) < 1e-9);
    coiled.tickSkills(22.99);
    assert.equal(coiled.castSkill('dragon'), false);
    coiled.tickSkills(0.01);
    assert.equal(coiled.castSkill('dragon'), true);
    coiled.reset();
    assert.equal(coiled.dragonCoilLeft, 0);
    assert.equal(coiled.castSkill('dragon'), true);
});
test('coiled body collects fruit and balls outside the head cell once', () => {
    const w = world();
    const [hx, hy] = w.snake[0];
    const length = w.snake.length;
    w.berry = [hx, hy - 1];
    w.special = {x: hx, y: hy + 1, kind: 'star', ttl: 9};
    w.spits = [{x: hx + 1, y: hy + 1, vx: 0, vy: 0, armed: true}];
    w.castSkill('dragon');
    const events = w.tickSkills(0.5);
    assert.deepEqual(events.map(e => e.amount), [10, 30, 40]);
    assert.equal(w.pendingGrow, 3);
    assert.equal(w.eaten, 2);
    assert.deepEqual(w.tickSkills(0.01), []);
    for (let i = 0; i < 3; i++) w.step();
    assert.equal(w.snake.length, length + 3);
    assert.equal(w.pendingGrow, 0);
});
test('coiled body contacts follow the visible pieces at the wrap seam', () => {
    const clear = world();
    const [hx, hy] = clear.snake[0];
    clear.berry = [hx - 2, hy - 1];
    clear.castSkill('dragon');
    assert.deepEqual(clear.tickSkills(0.01), []);

    const w = world('zen');
    w.snake = [[18, 7], [17, 7], [16, 7]];
    w.berry = [0, 7];
    w.special = {x: 19, y: 7, kind: 'star', ttl: 9};
    w.spits = [{x: 10, y: 7, vx: 0, vy: 0, armed: true}];
    w.castSkill('dragon');
    assert.deepEqual(w.tickSkills(0.5).map(e => e.amount), [30]);
    w.step();
    assert.deepEqual(w.tickSkills(0.01, 0.5).map(e => e.amount), [10]);
    assert.equal(w.spits.length, 1);
    assert.deepEqual(w.tickSkills(0.01, 0.51), []);
});
test('coiling follows the ordinary snake head through all four walls on every atlas frame', () => {
    const cell = 32;
    const cases: [Cell, Cell][] = [
        [[17, 7], [1, 0]], [[2, 7], [-1, 0]],
        [[8, 11], [0, 1]], [[8, 2], [0, -1]],
    ];
    for (const [head, dir] of cases) {
        const w = world('zen');
        w.snake = [head, [head[0] - dir[0], head[1] - dir[1]]];
        w.direction = dir;
        w.castSkill('dragon');
        for (let step = 0; step < 6; step++, w.step()) {
            for (let i = 0; i <= 24; i++) {
                const lead = i / 24;
                const {head: ordinary} = snakePolylines(w, lead, cell, w.cols, w.rows);
                for (const remaining of [7, 6.8, 6.7, 6.6, 4, 0.5, 0.4, 0.2, 0.1]) {
                    w.dragonCoilLeft = remaining;
                    const pose = w.coilPose(lead);
                    assert.ok(Math.abs(pose.x * cell - ordinary.x) < 1e-8);
                    assert.ok(Math.abs((w.rows - pose.y) * cell - ordinary.y) < 1e-8);
                }
            }
        }
    }
});
test('turning along a wall keeps the same centre and clears the old projection', () => {
    const w = world('zen');
    w.snake = [[19, 7], [18, 7], [17, 7]];
    w.castSkill('dragon');
    w.tickSkills(0.5);
    assert.equal(w.turn(0, -1), true);
    const leaving = w.coilPose(1);
    w.step();
    const turned = w.coilPose(0);
    assert.equal(leaving.x + leaving.wrapX, turned.x);
    assert.equal(leaving.y, turned.y);
    assert.equal(turned.wrapX, 0);
    assert.equal(turned.wrapY, 0);
    assert.equal(w.coilPose(0.75).y, turned.y - 0.75);
    w.berry = [19, 7];
    assert.deepEqual(w.tickSkills(0.01), []);
});
test('the coiled body can reach fruit in the bottom row before the head does', () => {
    const w = world('zen');
    w.snake = [[8, 13], [7, 13], [6, 13]];
    w.direction = [1, 0];
    w.berry = [9, 13];
    w.castSkill('dragon');
    assert.equal(w.tickSkills(0.5)[0]?.amount, 10);
    assert.deepEqual(w.snake[0], [8, 13]);
});
test('spit starts at supplied mouth and chooses a random direction at constant speed', () => {
    const velocities: number[][]=[];
    for(const random of [0,.25,.5,.75]) {
        const w=world();w.rng.random=()=>random;
        assert.equal(w.castSkill('dufaxing',[6.2,6.1]),true);
        const p=w.spits[0];
        assert.equal(p.x,6.2);assert.equal(p.y,6.1);assert.equal(p.armed,false);
        assert.ok(Math.abs(Math.hypot(p.vx,p.vy)-.85)<1e-10);
        velocities.push([p.vx,p.vy]);
        w.tickSkills(.05);assert.equal(w.score,0);
    }
    assert.ok(velocities[0][0]>0&&velocities[1][1]>0&&velocities[2][0]<0&&velocities[3][1]<0);
});
test('all four walls reflect balls, including zen mode, without leaving the map', () => {
    for(const mode of ['classic','zen'] as const) {
        const w=world(mode);
        w.spits=[{x:19.19,y:3,vx:.85,vy:0,armed:true},{x:-.19,y:3,vx:-.85,vy:0,armed:true},
            {x:2,y:13.19,vx:0,vy:.85,armed:true},{x:2,y:-.19,vx:0,vy:-.85,armed:true}];
        w.tickSkills(.1);
        assert.ok(w.spits[0].vx<0&&w.spits[1].vx>0&&w.spits[2].vy<0&&w.spits[3].vy>0);
        for(const p of w.spits) assert.ok(p.x>=-.2&&p.x<=19.2&&p.y>=-.2&&p.y<=13.2);
    }
});
test('head collects once for exactly 40; body contact and multipliers do not affect skill reward', () => {
    const w=world(), [x,y]=w.snake[0];
    w.mult=2;w.multLeft=3;
    w.spits=[{x:x+.8,y,vx:.85,vy:0,armed:true},{x:x-2,y,vx:0,vy:.85,armed:true}];
    const length=w.snake.length;
    const events=w.step();
    assert.equal(w.score,40);assert.equal(w.snake.length,length);assert.equal(w.eaten,0);
    assert.equal(w.multLeft,3);assert.equal(w.spits.length,1);
    assert.equal(events.filter(e=>e.type==='skill-eat').length,1);
    w.tickSkills(.01);assert.equal(w.score,40);
});
test('moving ball can reach stationary head; wall-side casting does not instantly award points', () => {
    const w=world(),[x,y]=w.snake[0];
    w.spits=[{x:x+.6,y,vx:-.85,vy:0,armed:true}];
    assert.equal(w.tickSkills(.2)[0].amount,40);
    const edge=world();edge.snake=[[19,4],[18,4]];
    edge.castSkill('dufaxing');edge.tickSkills(.05);
    assert.equal(edge.score,0);assert.equal(edge.spits.length,1);
});
test('zen wrapping never collects a ball across the middle of the map', () => {
    const w=world('zen');w.snake=[[19,5],[18,5]];
    w.spits=[{x:10,y:5,vx:0,vy:.85,armed:true}];
    w.step();assert.equal(w.score,0);assert.equal(w.spits.length,1);
});
test('spit uses fruit-sized pale-yellow circles', () => {
    const w=world();w.castSkill('dufaxing');
    const frame=paintField({world:w,cols:20,rows:14,cell:32,clock:0,lead:0,blink:false,pulse:1,tongue:0,fx:new FX(),mascot:false});
    const ball=frame.cmds.find(c=>c.op==='circle'&&c.fill==='#f5e89c');
    assert.ok(ball);assert.equal(ball.r,32*.3);
});
