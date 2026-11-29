spacing 0.02
ghost_layers 3

outer plate
line bottom       0 0        2 0
line right        2 0        2 1.20
line arm_top      2 1.20     1.890 1.20
line notch_right  1.890 1.20 1.890 0.60
line notch_floor  1.890 0.60 1.825 0.60
line notch_left   1.825 0.60 1.825 1.20
line top          1.825 1.20 0.20 1.20
arc shoulder_arc  0.20 1.00  0.20 90 90
line left         0 1.00     0 0
end

hole first_circle
circle circle_a 0.62 0.53 0.18 cw
end

hole second_circle
circle circle_b 1.04 0.53 0.16 cw
end

hole capsule_hole
line capsule 1.36 0.98 1.58 0.98
arc  capsule 1.58 0.90 0.08 90 -180
line capsule 1.58 0.82 1.36 0.82
arc  capsule 1.36 0.90 0.08 -90 -180
end
